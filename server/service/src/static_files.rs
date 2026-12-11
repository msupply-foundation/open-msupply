use actix_multipart::form::tempfile::TempFile;
use anyhow::Context;
use repository::sync_file_reference_row::SyncFileReferenceRow;
use reqwest::Response;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Error;
use std::ops::Deref;
use std::path::{Component, Path, PathBuf};
use std::str::FromStr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::fs::File;
use tokio::io::AsyncWriteExt;
use util::uuid::uuid;
use util::{move_file, sanitize_filename};

#[derive(Debug, PartialEq, Serialize)]
pub struct StaticFile {
    pub id: String,
    pub name: String,
    pub path: String,
}

const STATIC_FILE_DIR: &str = "static_files";
const TEMPORARY_DIR: &str = "tmp";

/// When the temporary folder was last swept for expired files, in ms since the epoch.
static LAST_TEMPORARY_SWEEP: AtomicU64 = AtomicU64::new(0);

#[derive(Clone)]
pub enum StaticFileCategory {
    Temporary(String), // Kept for an hour, found only for the user who made it (User Id)
    SyncFile(String, String), // Files to be synced (Table Name, Record Id)
}

/// A path component a caller supplied that cannot be used as one.
///
/// A type of its own rather than a bare `anyhow!`, so the HTTP layers can answer 400
/// instead of 500: every one of these is the request's fault, not the server's. The
/// signatures around it stay `anyhow::Result`, so it travels as a cause to downcast on.
#[derive(Debug, thiserror::Error)]
pub enum InvalidFilePath {
    #[error("Invalid sync file path segment: {0:?}")]
    Segment(String),
    #[error("File name is empty once sanitized, nothing left to store it under")]
    EmptyFileName,
}

impl InvalidFilePath {
    /// Whether an error raised anywhere under this module is one of these.
    pub fn is_in(error: &anyhow::Error) -> bool {
        error.downcast_ref::<InvalidFilePath>().is_some()
    }
}

/// One component of a sync file's directory, which must be a plain path segment.
///
/// `table_name` and `record_id` reach this module as URL path segments (and, for
/// resumable uploads, from client-supplied TUS metadata). Actix percent-decodes a
/// segment *after* routing, so `%2F` arrives here as a real separator and `..` would
/// climb out of the base directory once joined.
fn validate_path_segment(segment: &str) -> anyhow::Result<()> {
    let mut components = Path::new(segment).components();

    match (components.next(), components.next()) {
        // Exactly one component, and the path didn't normalise anything away
        (Some(Component::Normal(name)), None) if name.to_str() == Some(segment) => Ok(()),
        _ => Err(InvalidFilePath::Segment(segment.to_string()).into()),
    }
}

impl StaticFileCategory {
    pub fn to_path_buf(&self) -> PathBuf {
        match self {
            StaticFileCategory::Temporary(_) => PathBuf::from(TEMPORARY_DIR),
            StaticFileCategory::SyncFile(table_name, record_id) => {
                PathBuf::from("sync_files").join(table_name).join(record_id)
            }
        }
    }

    /// What the file's name on disk starts with, before `_<its name>`. A temporary file's
    /// starts with its user's id, so a lookup finds only that user's files.
    fn file_key(&self, id: &str) -> String {
        match self {
            // Hashed: a user id can hold characters a file name can't, and file systems that
            // ignore case would read "abc" and "ABC" as one
            StaticFileCategory::Temporary(user_id) => {
                format!("{}_{id}", hex::encode(Sha256::digest(user_id)))
            }
            StaticFileCategory::SyncFile(..) => id.to_string(),
        }
    }
}

impl StaticFile {
    pub fn to_path_buf(&self) -> PathBuf {
        PathBuf::from(&self.path)
    }
}

/// Stores files in a temp storage and associate an id with each file.
/// This can, for example, be used to deposition a file for a user and the user can pick up the file
/// by id within a certain time frame.
///
/// Old files are deleted automatically.

#[derive(Debug, Clone)]
pub struct StaticFileService {
    pub dir: PathBuf,
    /// Time [s] for how long static files are kept before they are discarded
    pub max_lifetime_millis: u64,
    /// When the temporary folder was last swept: the server's own clock, a test's own
    last_sweep: &'static AtomicU64,
}
impl StaticFileService {
    pub fn new(base_dir: &str) -> anyhow::Result<Self> {
        let file_dir = PathBuf::from_str(base_dir)?.join(STATIC_FILE_DIR);
        Ok(StaticFileService {
            dir: file_dir,
            max_lifetime_millis: 60 * 60 * 1000, // 1 hours
            last_sweep: &LAST_TEMPORARY_SWEEP,
        })
    }

    /// The on-disk directory for a category, created if missing, guaranteed to be
    /// inside the service's base directory.
    ///
    /// Every path built from a `StaticFileCategory` goes through here, so upload,
    /// download, delete and both sync transports are covered by the one check.
    fn ensure_category_dir(&self, category: &StaticFileCategory) -> anyhow::Result<PathBuf> {
        if let StaticFileCategory::SyncFile(table_name, record_id) = category {
            validate_path_segment(table_name)?;
            validate_path_segment(record_id)?;
        }

        let dir = self.dir.join(category.to_path_buf());
        std::fs::create_dir_all(&dir)?;

        // Second line of defence, the same shape as the guard in
        // `server/src/serve_frontend.rs`: whatever the components were, what they
        // resolve to on disk must still sit under the base directory.
        let canonical_dir = dir.canonicalize()?;
        let canonical_base = self.dir.canonicalize()?;
        if !canonical_dir.starts_with(&canonical_base) {
            return Err(anyhow::anyhow!(
                "Static file directory {canonical_dir:?} is outside {canonical_base:?}"
            ));
        }

        Ok(dir)
    }

    /// The on-disk path for one file in a category, guaranteed to sit directly in that
    /// category's directory.
    ///
    /// The directory components are not the only untrusted parts of the path. `id`
    /// reaches this layer from client-supplied TUS `Upload-Metadata` (`server/src/central/tus.rs`)
    /// and from `sync_file_reference` rows, which any site may author (that table's
    /// `SyncStyle.authoring` is `Anyone`), and `file_name` arrives beside it from the same
    /// two places. Both are joined into the path, so both need the same treatment as
    /// `table_name` and `record_id`.
    fn resolve_file_path(
        &self,
        category: &StaticFileCategory,
        id: &str,
        file_name: &str,
    ) -> anyhow::Result<(PathBuf, String)> {
        // An id is machine-generated (a uuid) everywhere it is legitimately produced, so
        // requiring a plain segment rejects a hostile one without narrowing anything real.
        validate_path_segment(id)?;

        // A file name is a human's, so it is repaired rather than refused - the same
        // treatment `move_temp_file` already gave it, moved to the sink so every caller
        // gets it.
        let file_name = sanitize_filename(file_name.to_string());
        if file_name.is_empty() {
            return Err(InvalidFilePath::EmptyFileName.into());
        }

        // After the components are settled, so a refused one creates no directory
        let dir = self.ensure_category_dir(category)?;
        let file_path = dir.join(format!("{}_{file_name}", category.file_key(id)));

        // Whatever those two components were, the file must land in the directory
        // `ensure_category_dir` just proved is inside the base.
        if file_path.parent() != Some(dir.as_path()) {
            return Err(anyhow::anyhow!(
                "Static file path {file_path:?} is not directly inside {dir:?}"
            ));
        }

        Ok((file_path, file_name))
    }

    // Temp file in this case refers to system 'TempFile' not our own definition of Temporary file
    // at the time of method creation TempFile only comes from web multipart
    pub fn move_temp_file(
        &self,
        temp_file: &TempFile,
        category: &StaticFileCategory,
        file_id: Option<String>,
    ) -> anyhow::Result<StaticFile> {
        let file_name = temp_file
            .file_name
            .clone()
            .context("Filename not provided")?;

        // reserve_file sanitizes the name (see resolve_file_path)
        let static_file = self.reserve_file(&file_name, category, file_id)?;
        let destination = Path::new(&static_file.path);
        // Is this blocking ? If it is it a problem ?
        move_file(temp_file.file.path(), destination).context("Problem moving file")?;

        Ok(static_file)
    }

    /// Checks filepath and creates uuid for a file without creating the file itself
    ///
    /// # Example
    ///
    /// ```
    /// use service::static_files::StaticFileService;
    /// use std::io::Write;
    /// use std::fs::File;
    ///
    /// let static_file_service = StaticFileService::new("/tmp/").unwrap();
    ///
    /// let static_file = static_file_service.reserve_file("test.txt", &StaticFileCategory::Temporary("user_id".to_string()), None).unwrap();
    /// let mut file = File::create(static_file.path).unwrap();
    /// write!(file, "Good thing this filename was reserved, and path created!");
    ///
    /// ```
    pub fn reserve_file(
        &self,
        file_name: &str,
        category: &StaticFileCategory,
        file_id: Option<String>,
    ) -> anyhow::Result<StaticFile> {
        let id = match file_id {
            Some(file_id) => file_id,
            None => uuid(),
        };

        let (file_path, file_name) = self.resolve_file_path(category, &id, file_name)?;

        Ok(StaticFile {
            id,
            name: file_name,
            path: file_path.to_string_lossy().to_string(),
        })
    }

    pub fn store_file(
        &self,
        file_name: &str,
        category: StaticFileCategory,
        bytes: &[u8],
    ) -> anyhow::Result<StaticFile> {
        let id = uuid();

        let (file_path, file_name) = self.resolve_file_path(&category, &id, file_name)?;

        let file = StaticFile {
            id,
            name: file_name,
            path: file_path.to_string_lossy().to_string(),
        };
        std::fs::write(&file.path, bytes)?;
        Ok(file)
    }

    pub fn find_file(
        &self,
        id: &str,
        category: StaticFileCategory,
    ) -> anyhow::Result<Option<StaticFile>> {
        let key = category.file_key(id);
        let dir = match category {
            StaticFileCategory::Temporary(_) => {
                self.sweep_temporary_files();
                let dir = self.dir.join(TEMPORARY_DIR);
                if !dir.is_dir() {
                    return Ok(None);
                }
                dir
            }
            StaticFileCategory::SyncFile(..) => self.ensure_category_dir(&category)?,
        };

        let file_path = match find_file_in_dir(&key, &dir)? {
            Some(path) => path,
            None => return Ok(None),
        };
        // The sweep runs every few minutes, so an expired file can still be on disk
        if let StaticFileCategory::Temporary(_) = category
            && is_expired(&std::fs::metadata(&file_path)?, self.max_lifetime_millis)
        {
            delete_temporary_file(&file_path);
            return Ok(None);
        }
        let original_file_name = parse_original_file_name(&key, &file_path)
            .ok_or_else(|| anyhow::Error::msg("Internal error: can't parse file name"))?;

        Ok(Some(StaticFile {
            id: id.to_string(),
            name: original_file_name,
            path: file_path.to_string_lossy().to_string(),
        }))
    }

    /// Deletes every user's expired temporary files, at most once every twelfth of their
    /// lifetime (5 minutes) rather than on every lookup. Housekeeping, so a failure is logged
    /// rather than failing the lookup that ran it.
    fn sweep_temporary_files(&self) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let interval = self.max_lifetime_millis / 12;
        if claim_sweep(self.last_sweep, now, interval) {
            let root = self.dir.join(TEMPORARY_DIR);
            if root.is_dir()
                && let Err(err) = delete_temporary_files(&root, self.max_lifetime_millis)
            {
                log::error!("Failed to sweep temporary files: {err}");
            }
        }
    }

    /// Look up a synced file on disk and open it for serving over HTTP. Shared by the
    /// v6 and v7 central `download_file` endpoints (auth differs per transport; the
    /// file lookup does not). `None` = no file with this id on disk.
    pub fn open_sync_file(
        &self,
        table_name: String,
        record_id: String,
        id: &str,
    ) -> anyhow::Result<Option<(actix_files::NamedFile, StaticFile)>> {
        let category = StaticFileCategory::SyncFile(table_name, record_id);
        let Some(file) = self.find_file(id, category)? else {
            return Ok(None);
        };
        let named_file = actix_files::NamedFile::open(&file.path)?;
        Ok(Some((named_file, file)))
    }

    pub async fn download_file_in_chunks(
        &self,
        sync_file: &SyncFileReferenceRow,
        mut download_response: Response,
    ) -> anyhow::Result<StaticFile> {
        let category =
            StaticFileCategory::SyncFile(sync_file.table_name.clone(), sync_file.record_id.clone());

        let file =
            self.reserve_file(&sync_file.file_name, &category, Some(sync_file.id.clone()))?;

        // Stream into a `partial_`-prefixed name that find_file's `{id}_` prefix match can
        // never surface, then rename into place once the stream completes — so an aborted
        // download (dropped request, connection failure) is never served as a complete file.
        // A stale partial file (e.g. this future dropped mid-await) is invisible to lookups
        // and gets truncated by File::create on the next attempt.
        let final_path = PathBuf::from(&file.path);
        let partial_path = final_path.with_file_name(format!(
            "partial_{}",
            final_path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default()
        ));

        let download = async {
            let mut file_handle = File::create(&partial_path).await?;
            loop {
                let Some(bytes) = download_response.chunk().await? else {
                    break;
                };

                tokio::io::copy(&mut bytes.deref(), &mut file_handle).await?;
            }
            file_handle.flush().await?;
            Ok::<_, anyhow::Error>(())
        };

        if let Err(error) = download.await {
            let _ = std::fs::remove_file(&partial_path);
            return Err(error);
        }

        // Same directory, so the rename is atomic.
        std::fs::rename(&partial_path, &final_path)?;

        Ok(StaticFile {
            id: sync_file.id.clone(),
            // The reserved name, not the row's - reserve_file sanitizes, and this has to
            // describe what is actually on disk
            name: file.name,
            path: file.path.to_string(),
        })
    }
}

/// Returns the file name part of the path like:
/// `./static_file_path/{uuid}_{file_name};
fn parse_original_file_name(id: &str, file_path: &Path) -> Option<String> {
    let file_name = file_path.file_name()?.to_string_lossy();
    let name = &file_name[id.len() + 1..];
    if name.is_empty() {
        // something is wrong...
        return None;
    }
    Some(name.to_string())
}

/// Finds file starting with the provided id
fn find_file_in_dir(id: &str, file_dir: &PathBuf) -> Result<Option<PathBuf>, Error> {
    let starts_with = format!("{id}_");
    let paths = std::fs::read_dir(file_dir)?;
    for path in paths {
        let entry = path?;
        let entry_path = entry.path();
        let metadata = match entry.metadata() {
            Ok(metadata) => metadata,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => continue,
            Err(err) => return Err(err),
        };
        if !metadata.is_file() {
            continue;
        }

        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with(&starts_with) {
            return Ok(Some(entry_path));
        }
    }

    Ok(None)
}

/// Whether a sweep is due `interval` ms after the last one, claiming it if so: of several
/// lookups at once, one sweeps.
fn claim_sweep(last_sweep: &AtomicU64, now: u64, interval: u64) -> bool {
    let last = last_sweep.load(Ordering::Relaxed);
    now.saturating_sub(last) >= interval
        && last_sweep
            .compare_exchange(last, now, Ordering::Relaxed, Ordering::Relaxed)
            .is_ok()
}

fn is_expired(metadata: &std::fs::Metadata, max_life_time_millis: u64) -> bool {
    let Ok(file_time) = metadata.modified() else {
        return false;
    };
    SystemTime::now()
        .duration_since(file_time)
        .unwrap_or(Duration::from_secs(0))
        > Duration::from_millis(max_life_time_millis)
}

fn delete_temporary_file(path: &Path) {
    log::info!("Delete old static file: {path:?}");
    std::fs::remove_file(path).unwrap_or_else(|err| {
        log::error!("Failed to delete old static file: {err}");
    });
}

fn delete_temporary_files(file_dir: &PathBuf, max_life_time_millis: u64) -> Result<(), Error> {
    let paths = std::fs::read_dir(file_dir)?;
    for path in paths {
        let entry = path?;
        let entry_path = entry.path();
        let metadata = match entry.metadata() {
            Ok(metadata) => metadata,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => continue,
            Err(err) => return Err(err),
        };
        if metadata.is_file() && is_expired(&metadata, max_life_time_millis) {
            delete_temporary_file(&entry_path);
        }
    }

    Ok(())
}

#[cfg(test)]
mod test {
    use std::{
        fs,
        path::{Path, PathBuf},
        str::FromStr,
        time::Duration,
    };

    use crate::static_files::StaticFileCategory;

    use super::{InvalidFilePath, STATIC_FILE_DIR, StaticFileService, TEMPORARY_DIR, claim_sweep};
    use std::sync::atomic::AtomicU64;

    /// A sweep clock of the test's own, so other tests' sweeps don't decide whether its runs
    fn own_sweep_clock(last_sweep: u64) -> &'static AtomicU64 {
        Box::leak(Box::new(AtomicU64::new(last_sweep)))
    }

    const TEST_DIR: &str = "test_static_files";

    #[test]
    fn test_static_file_storage() {
        let mut service = StaticFileService::new(".").unwrap();
        service.dir = PathBuf::from_str(TEST_DIR).unwrap();
        service.max_lifetime_millis = 100;
        service.last_sweep = own_sweep_clock(0);
        let test_dir = std::env::current_dir().unwrap().join(TEST_DIR);
        if fs::metadata(&test_dir).is_ok() {
            fs::remove_dir_all(&test_dir).unwrap();
        }

        // Temporary file
        let temporary = StaticFileCategory::Temporary("user_a".to_string());
        let file_in = service
            .store_file("test_file", temporary.clone(), "data".as_bytes())
            .unwrap();
        let file_out = service
            .find_file(&file_in.id, temporary.clone())
            .unwrap()
            .unwrap();
        assert_eq!(file_in, file_out);

        // sync file upload
        let sync_file_in = service
            .store_file(
                "test_sync_file",
                StaticFileCategory::SyncFile("asset".to_string(), "asset_id".to_string()),
                "data".as_bytes(),
            )
            .unwrap();

        let sync_file_out = service
            .find_file(
                &sync_file_in.id,
                StaticFileCategory::SyncFile("asset".to_string(), "asset_id".to_string()),
            )
            .unwrap()
            .unwrap();
        assert_eq!(sync_file_in, sync_file_out);

        std::thread::sleep(Duration::from_millis(service.max_lifetime_millis + 1));

        // Check that the temporary file is deleted after expected lifespan
        assert!(service.find_file(&file_in.id, temporary).unwrap().is_none());

        // Check that the sync file is not deleted
        assert!(
            service
                .find_file(
                    &sync_file_in.id,
                    StaticFileCategory::SyncFile("asset".to_string(), "asset_id".to_string())
                )
                .unwrap()
                .is_some()
        );

        // Clean up
        fs::remove_dir_all(&test_dir).unwrap();
    }

    /// Security audit DS-2: `table_name`/`record_id` are URL path segments, and actix
    /// percent-decodes them after routing, so `..%2F..%2F..` reaches this layer as real
    /// traversal. Nothing may be created, found or served outside the base directory.
    /// A service whose base directory is nested inside `temp_dir`, so anything that
    /// escapes the base lands somewhere the test owns and can look at, rather than in
    /// the shared system temp directory.
    fn service_in(temp_dir: &tempfile::TempDir) -> StaticFileService {
        let mut service = StaticFileService::new(".").unwrap();
        service.dir = temp_dir.path().join("data").join(STATIC_FILE_DIR);
        service.last_sweep = own_sweep_clock(0);
        std::fs::create_dir_all(&service.dir).unwrap();
        service
    }

    /// Every entry below `temp_dir` that is not inside the service's base directory.
    fn escaped_entries(temp_dir: &tempfile::TempDir, service: &StaticFileService) -> Vec<PathBuf> {
        fn walk(dir: &Path, into: &mut Vec<PathBuf>) {
            let Ok(entries) = std::fs::read_dir(dir) else {
                return;
            };
            for entry in entries.filter_map(|entry| entry.ok()) {
                into.push(entry.path());
                if entry.path().is_dir() {
                    walk(&entry.path(), into);
                }
            }
        }

        let mut found = Vec::new();
        walk(temp_dir.path(), &mut found);
        found
            .into_iter()
            .filter(|path| !path.starts_with(&service.dir))
            .filter(|path| !service.dir.starts_with(path))
            .collect()
    }

    #[test]
    fn sync_file_path_segments_cannot_escape_the_base_dir() {
        let temp_dir = tempfile::tempdir().unwrap();
        let service = service_in(&temp_dir);

        let traversals = [
            "../../../../escaped",
            "..",
            "a/b",
            "/etc",
            ".",
            "",
            "asset/../../escaped",
        ];

        for traversal in traversals {
            // As the table name…
            let category = StaticFileCategory::SyncFile(traversal.to_string(), "rec".to_string());
            assert!(
                service.reserve_file("payload.js", &category, None).is_err(),
                "reserve_file accepted table_name {:?}",
                traversal
            );
            assert!(
                service.find_file("some_id", category.clone()).is_err(),
                "find_file accepted table_name {:?}",
                traversal
            );
            assert!(
                service
                    .store_file("payload.js", category, "data".as_bytes())
                    .is_err(),
                "store_file accepted table_name {:?}",
                traversal
            );

            // …and as the record id
            let category = StaticFileCategory::SyncFile("asset".to_string(), traversal.to_string());
            assert!(
                service.reserve_file("payload.js", &category, None).is_err(),
                "reserve_file accepted record_id {:?}",
                traversal
            );
        }

        // Nothing was created outside the base directory by any of the above
        let escaped = escaped_entries(&temp_dir, &service);
        assert!(escaped.is_empty(), "traversal created {:?}", escaped);
    }

    /// The directory is only half the path. `file_id` comes from client-supplied TUS
    /// `Upload-Metadata` and from `sync_file_reference` rows (which any site may author),
    /// and both it and `file_name` are joined into the file name, so a traversal there
    /// escapes just as a traversal in `record_id` would.
    #[test]
    fn sync_file_id_and_name_cannot_escape_the_base_dir() {
        let temp_dir = tempfile::tempdir().unwrap();
        let service = service_in(&temp_dir);

        let category = StaticFileCategory::SyncFile("asset".to_string(), "rec".to_string());
        let category_dir = service.dir.join("sync_files").join("asset").join("rec");

        for traversal in ["../../../../escaped", "..", "a/b", "/etc", ".", ""] {
            // As the file id, which is refused outright - an id is machine-generated
            // everywhere it is legitimately produced
            let reserved =
                service.reserve_file("payload.js", &category, Some(traversal.to_string()));
            assert!(
                reserved.is_err(),
                "reserve_file accepted file_id {:?}, reserving {:?}",
                traversal,
                reserved.map(|file| file.path)
            );

            // As the file name, which is repaired rather than refused - either way it
            // must not leave the category directory
            if let Ok(file) = service.reserve_file(traversal, &category, None) {
                let path = PathBuf::from(&file.path);
                assert_eq!(
                    path.parent(),
                    Some(category_dir.as_path()),
                    "reserve_file put file_name {:?} at {:?}",
                    traversal,
                    path
                );
                assert!(!file.name.contains('/') && !file.name.contains('\\'));
            }
            if let Ok(file) = service.store_file(traversal, category.clone(), "data".as_bytes()) {
                let path = PathBuf::from(&file.path);
                assert_eq!(
                    path.parent(),
                    Some(category_dir.as_path()),
                    "store_file put file_name {:?} at {:?}",
                    traversal,
                    path
                );
            }
        }

        let escaped = escaped_entries(&temp_dir, &service);
        assert!(escaped.is_empty(), "traversal created {:?}", escaped);
    }

    /// The HTTP layers tell a bad request from a server fault by downcasting to this,
    /// so the type has to survive the trip out of each entry point rather than being
    /// flattened into a message on the way.
    #[test]
    fn a_refused_path_component_is_reported_as_an_invalid_file_path() {
        let temp_dir = tempfile::tempdir().unwrap();
        let service = service_in(&temp_dir);
        let traversing = StaticFileCategory::SyncFile("..".to_string(), "rec".to_string());
        let ordinary = StaticFileCategory::SyncFile("asset".to_string(), "rec".to_string());

        let error = service
            .reserve_file("payload.js", &traversing, None)
            .expect_err("a traversing table name should be refused");
        assert!(InvalidFilePath::is_in(&error), "{error:?}");

        let error = service
            .find_file("some_id", traversing.clone())
            .expect_err("a traversing table name should be refused");
        assert!(InvalidFilePath::is_in(&error), "{error:?}");

        let error = service
            .store_file("payload.js", traversing, "data".as_bytes())
            .expect_err("a traversing table name should be refused");
        assert!(InvalidFilePath::is_in(&error), "{error:?}");

        let error = service
            .reserve_file("payload.js", &ordinary, Some("..".to_string()))
            .expect_err("a traversing file id should be refused");
        assert!(InvalidFilePath::is_in(&error), "{error:?}");

        // A name with nothing left after sanitizing is the same kind of thing
        let error = service
            .reserve_file("", &ordinary, None)
            .expect_err("a file name that sanitizes to nothing should be refused");
        assert!(InvalidFilePath::is_in(&error), "{error:?}");

        // ...and an ordinary failure is not, or every one of them would answer 400
        assert!(!InvalidFilePath::is_in(&anyhow::anyhow!("disk on fire")));
    }

    /// The other direction: ordinary ids must still work.
    #[test]
    fn ordinary_sync_file_paths_are_accepted() {
        let temp_dir = tempfile::tempdir().unwrap();
        let service = service_in(&temp_dir);

        let category = StaticFileCategory::SyncFile(
            "asset".to_string(),
            "01a04f2e-8a9c-7a1e-9d3b-1f2e3d4c5b6a".to_string(),
        );
        let file = service
            .store_file("report.pdf", category.clone(), "data".as_bytes())
            .unwrap();

        assert!(service.find_file(&file.id, category).unwrap().is_some());
        assert!(PathBuf::from(&file.path).starts_with(temp_dir.path()));
    }

    #[actix_rt::test]
    async fn download_file_in_chunks_only_exposes_completed_files() {
        use httpmock::{Method::GET, MockServer};
        use repository::sync_file_reference_row::SyncFileReferenceRow;

        let mock_server = MockServer::start();
        mock_server.mock(|when, then| {
            when.method(GET).path("/file");
            then.status(200).body("hello file bytes");
        });

        let temp_dir = tempfile::tempdir().unwrap();
        let mut service = StaticFileService::new(".").unwrap();
        service.dir = temp_dir.path().to_path_buf();

        let sync_file = SyncFileReferenceRow {
            id: "file1".to_string(),
            table_name: "asset".to_string(),
            record_id: "rec1".to_string(),
            file_name: "hello.txt".to_string(),
            ..Default::default()
        };
        let category = StaticFileCategory::SyncFile("asset".to_string(), "rec1".to_string());

        let response = reqwest::get(format!("{}/file", mock_server.base_url()))
            .await
            .unwrap();

        let file = service
            .download_file_in_chunks(&sync_file, response)
            .await
            .unwrap();

        assert_eq!(fs::read_to_string(&file.path).unwrap(), "hello file bytes");

        // The completed file is served under its final name…
        assert!(
            service
                .find_file("file1", category.clone())
                .unwrap()
                .is_some()
        );

        // …and no partial_ working file remains in the directory.
        let dir = temp_dir.path().join(category.to_path_buf());
        let leftovers: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|name| name.starts_with("partial_"))
            .collect();
        assert!(
            leftovers.is_empty(),
            "partial files left behind: {:?}",
            leftovers
        );
    }

    // covers: OMS-REG-RPT-09.22

    /// Someone else's lookup of a temporary file finds nothing, as if the id didn't exist.
    #[test]
    fn a_temporary_file_is_found_only_for_the_user_who_made_it() {
        let temp_dir = tempfile::tempdir().unwrap();
        let service = service_in(&temp_dir);
        let temporary = |user_id: &str| StaticFileCategory::Temporary(user_id.to_string());

        let file = service
            .store_file("users.xlsx", temporary("admin"), b"data")
            .unwrap();

        let found = service.find_file(&file.id, temporary("admin")).unwrap();
        assert_eq!(found, Some(file));
        let id = found.unwrap().id;
        assert!(
            service
                .find_file(&id, temporary("store_user"))
                .unwrap()
                .is_none()
        );
    }

    /// Ids that differ only in case, or hold characters a file name can't, each still get
    /// files of their own, all in the one temporary folder.
    #[test]
    fn every_user_id_gets_files_of_its_own() {
        let temp_dir = tempfile::tempdir().unwrap();
        let service = service_in(&temp_dir);
        let temporary = |user_id: &str| StaticFileCategory::Temporary(user_id.to_string());
        let ids = ["abc", "ABC", "abc.", "abc ", "a/../b", "..", "", "a:b?*"];

        let files: Vec<_> = ids
            .iter()
            .map(|id| service.store_file("f.txt", temporary(id), b"x").unwrap())
            .collect();

        for (file, owner) in files.iter().zip(ids) {
            assert_eq!(
                Path::new(&file.path).parent(),
                Some(service.dir.join(TEMPORARY_DIR).as_path())
            );
            for user in ids {
                let found = service.find_file(&file.id, temporary(user)).unwrap();
                assert_eq!(
                    found.is_some(),
                    user == owner,
                    "{owner:?}'s file as {user:?}"
                );
            }
        }
    }

    /// One user's lookup deletes every user's expired temporary files, not only their own.
    #[test]
    fn expired_temporary_files_are_deleted_for_every_user() {
        let temp_dir = tempfile::tempdir().unwrap();
        let mut service = service_in(&temp_dir);
        service.max_lifetime_millis = 100;
        let temporary = |user_id: &str| StaticFileCategory::Temporary(user_id.to_string());
        let old = service
            .store_file("old.xlsx", temporary("other_user"), b"x")
            .unwrap();

        std::thread::sleep(Duration::from_millis(service.max_lifetime_millis + 1));
        service.find_file("any_id", temporary("user")).unwrap();

        assert!(!Path::new(&old.path).exists());
    }

    /// The sweep runs every few minutes, so a lookup checks the file it finds: one past its
    /// hour is deleted, not served.
    #[test]
    fn an_expired_file_is_not_found_between_sweeps() {
        let temp_dir = tempfile::tempdir().unwrap();
        let mut service = service_in(&temp_dir);
        service.max_lifetime_millis = 100;
        let temporary = StaticFileCategory::Temporary("user".to_string());
        let file = service
            .store_file("old.xlsx", temporary.clone(), b"x")
            .unwrap();
        // No sweep is due
        service.last_sweep = own_sweep_clock(u64::MAX);

        std::thread::sleep(Duration::from_millis(service.max_lifetime_millis + 1));

        assert!(service.find_file(&file.id, temporary).unwrap().is_none());
        assert!(!Path::new(&file.path).exists());
    }

    /// Looking up an id, even a made-up one, leaves nothing on disk.
    #[test]
    fn a_lookup_leaves_nothing_on_disk() {
        let temp_dir = tempfile::tempdir().unwrap();
        let service = service_in(&temp_dir);
        let category = StaticFileCategory::Temporary("no_files_yet".to_string());

        assert!(service.find_file("made-up", category).unwrap().is_none());

        assert!(!service.dir.join(TEMPORARY_DIR).exists());
    }

    /// The sweep runs once per interval, however many lookups ask.
    #[test]
    fn a_sweep_is_claimed_once_per_interval() {
        let last_sweep = AtomicU64::new(0);

        assert!(claim_sweep(&last_sweep, 1_000, 300));
        assert!(!claim_sweep(&last_sweep, 1_000, 300));
        assert!(!claim_sweep(&last_sweep, 1_299, 300));
        assert!(claim_sweep(&last_sweep, 1_300, 300));
    }

    /// A file stored before files were named for their user, as `<id>_<name>`, isn't found
    /// for anyone, and the sweep deletes it once its hour is up.
    #[test]
    fn a_file_from_before_the_upgrade_is_found_for_no_one() {
        let temp_dir = tempfile::tempdir().unwrap();
        let mut service = service_in(&temp_dir);
        service.max_lifetime_millis = 100;
        let temporary = |user_id: &str| StaticFileCategory::Temporary(user_id.to_string());
        let tmp = service.dir.join(TEMPORARY_DIR);
        fs::create_dir_all(&tmp).unwrap();
        let id = "01a2b3c4-d5e6-7f80-9a0b-c1d2e3f4a5b6";
        let old = tmp.join(format!("{id}_users.xlsx"));
        fs::write(&old, b"x").unwrap();

        for user in ["", "admin", "user"] {
            assert!(service.find_file(id, temporary(user)).unwrap().is_none());
        }
        assert!(old.exists(), "kept until its hour is up");

        std::thread::sleep(Duration::from_millis(service.max_lifetime_millis + 1));
        service.find_file("any_id", temporary("user")).unwrap();
        assert!(!old.exists());
    }

    /// A folder in the temporary folder that can't be read, such as one left by hand, fails
    /// neither the lookup that runs the sweep nor the sweep's work on the files beside it.
    #[cfg(unix)]
    #[test]
    fn an_unreadable_folder_fails_neither_the_lookup_nor_the_sweep() {
        use std::os::unix::fs::PermissionsExt;
        let temp_dir = tempfile::tempdir().unwrap();
        let mut service = service_in(&temp_dir);
        service.max_lifetime_millis = 100;
        let temporary = |user_id: &str| StaticFileCategory::Temporary(user_id.to_string());
        let old = service
            .store_file("old.xlsx", temporary("other_user"), b"x")
            .unwrap();
        std::thread::sleep(Duration::from_millis(service.max_lifetime_millis + 1));
        let file = service
            .store_file("new.xlsx", temporary("user"), b"x")
            .unwrap();
        let unreadable = service.dir.join(TEMPORARY_DIR).join("unreadable");
        fs::create_dir(&unreadable).unwrap();
        fs::set_permissions(&unreadable, fs::Permissions::from_mode(0o000)).unwrap();

        let found = service.find_file(&file.id, temporary("user"));

        fs::set_permissions(&unreadable, fs::Permissions::from_mode(0o755)).unwrap();
        assert!(found.unwrap().is_some());
        assert!(!Path::new(&old.path).exists());
    }
}
