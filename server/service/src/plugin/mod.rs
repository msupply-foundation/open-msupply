use std::{
    collections::HashMap,
    sync::{Arc, RwLock},
    time::Instant,
};

use base64::{Engine, prelude::BASE64_STANDARD};
use log::{error, info};
use repository::{
    BackendPluginRowRepository, FrontendPluginFile, FrontendPluginRow, FrontendPluginRowRepository,
    HostRuntime, LEGACY_HOST_RUNTIME, PluginType, RepositoryError, migrations::Version,
};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use thiserror::Error;

use crate::{
    UploadedFile, UploadedFileJsonError,
    backend_plugin::{
        plugin_provider::{PluginBundle, PluginError, PluginInstance},
        types::graphql_query,
    },
    processors::ProcessorType,
    service_provider::ServiceContext,
    settings::Settings,
};
use form_plugin::{
    FormInstallOptions, FormInstallPreview, FormPluginInstallError, InstalledDocumentType,
    install_form_plugins, preview_form_plugins,
};

pub(crate) const SIGNATURE_TAG: &str = "SIGNATURE";
pub(crate) const CERTIFICATE_TAG: &str = "CERTIFICATE";
pub(crate) const PRIVATE_KEY_TAG: &str = "PRIVATE KEY";

pub(crate) const SHA256_NAME: &str = "sha-256";
pub(crate) const VERIFICATION_ALGO_PSS: &str = "pss";

pub(crate) const PLUGIN_FILE_DIR: &str = "plugins";
pub(crate) const PLUGIN_CERT_DIR: &str = "plugin_certs";
pub(crate) const MANIFEST_FILE: &str = "manifest.json";
pub(crate) const MANIFEST_SIGNATURE_FILE: &str = "manifest.signature";
pub(crate) const PLUGIN_FILE: &str = "plugin.json";

pub mod form_plugin;
pub mod manifest;
pub mod plugin_files;
pub mod validation;

#[derive(Error, Debug)]
pub enum InstallUploadedPluginError {
    #[error(transparent)]
    UploadedFileJsonError(#[from] UploadedFileJsonError),
    #[error(transparent)]
    FormPlugin(#[from] FormPluginInstallError),
    #[error(transparent)]
    DatabaseError(#[from] RepositoryError),
}

/// What an install wrote: the bundle's rows, plus the registry entries its form
/// plugins left behind, which depend on the programs chosen and on what was
/// already installed.
pub struct InstalledPluginBundle {
    pub bundle: PluginBundle,
    pub document_types: Vec<InstalledDocumentType>,
}

/// An uploaded bundle read before installing: its rows, and how its form
/// plugins stand against this server, for the choices an install needs.
pub struct UploadedPluginInfo {
    pub bundle: PluginBundle,
    pub form_install_preview: FormInstallPreview,
}

#[derive(Error, Debug)]
pub enum GetUploadedPluginInfoError {
    #[error(transparent)]
    UploadedFileJsonError(#[from] UploadedFileJsonError),
    #[error(transparent)]
    DatabaseError(#[from] RepositoryError),
}

#[derive(Error, Debug)]
pub enum UninstallPluginError {
    #[error("Plugin not found")]
    PluginNotFound,
    #[error(transparent)]
    DatabaseError(#[from] RepositoryError),
}

#[derive(Clone, Debug)]
pub struct UninstallPluginResult {
    pub id: String,
    pub code: String,
    pub kind: InstalledPluginKind,
}
#[derive(Error, Debug)]
pub enum PluginGraphqlQueryError {
    #[error(transparent)]
    PluginError(#[from] PluginError),
    #[error("Graphql query plugin with specified code not found")]
    NotFound,
}

#[derive(Clone, Debug)]
pub struct FrontendPluginMetadata {
    pub id: String,
    pub code: String,
    pub version: Version,
    pub entry_point: String,
    /// Which front end can load this bundle, compared for equality against the
    /// runtime the asking client declares (`get_frontend_plugins_metadata`).
    pub host_runtime: String,
    /// Hex-encoded SHA-256 of the concatenated file contents — used as a
    /// cache-busting URL token so the browser only refetches when the bundle
    /// actually changes.
    pub hash: String,
}

#[derive(Debug)]
pub struct FrontendPlugin {
    metadata: FrontendPluginMetadata,
    /// In FrontendPluginRow.files file content is stored as base64_string
    /// This structure will help cache and server file content as a string
    files_content: HashMap<String /* file name */, Vec<u8>>,
}

/// Every server-compatible frontend plugin currently installed, keyed by ROW
/// ID rather than by code.
///
/// One code can be present several times over: while the new front end is
/// rolling out, a site holds two bundles of the same plugin — a React one for
/// the old UI and an ESM one for the new — and has to hand each host the one
/// it can load. Keying by code would mean choosing between them at bind time,
/// before anyone has asked, which is exactly the choice that cannot be made
/// then. Narrowing to one bundle per code is discovery's job instead, once the
/// asking client has declared what it can load
/// (`get_frontend_plugins_metadata`).
#[derive(Clone)]
pub struct FrontendPluginCache(Arc<RwLock<HashMap<String /* plugin row id */, FrontendPlugin>>>);

impl FrontendPluginCache {
    pub(crate) fn new() -> Self {
        Self(Arc::new(RwLock::new(HashMap::new())))
    }
}

/// The plugin host runtime a client declares itself to be when it asks for the
/// installed set (`react`, `solid`, ...).
///
/// The server cannot infer it. Several front ends are served concurrently and
/// permanently by one binary — the SolidJS one at `/`, the React one at the
/// never-synced `/old-ui/` escape hatch — so "which host is asking?" is a
/// property of the request, not of the server. Adding a third is a client-side
/// change plus bundles that name it; nothing here needs to learn its name.
///
/// A caller that declares nothing is the React UI as it shipped before any of
/// this existed — the only client that was ever allowed not to declare.
pub fn asking_host_or_legacy(declared: Option<String>) -> String {
    declared.unwrap_or_else(|| LEGACY_HOST_RUNTIME.to_string())
}

#[derive(Deserialize, Debug)]
pub struct FrontendPluginFileRequest {
    /// The plugin ROW id, not its code — two bundles of one code are live at
    /// once and their entry files share a name, so the code alone no longer
    /// addresses a bundle. Clients never build this themselves: they use the
    /// `path` discovery handed them.
    plugin_id: String,
    filename: String,
}

#[derive(Debug, Error)]
pub enum FrontendPluginFileRequestError {
    #[error("Plugin id can't be found")]
    CannotFindPluginId,
    #[error("Plugin file can't be found")]
    CannotFindFile,
}

/// A unified view of an installed plugin (backend or frontend)
#[derive(Clone, Debug)]
pub struct InstalledPlugin {
    pub id: String,
    pub code: String,
    pub version: String,
    pub kind: InstalledPluginKind,
    pub types: Vec<String>,
    /// Which front end this bundle is for — `None` for backend plugins, which
    /// have no host.
    ///
    /// Present so the two rows that are now normal — one code, one version, a
    /// React bundle and a SolidJS one — are distinguishable to whoever is
    /// deciding which to uninstall. Without it the list shows one line twice,
    /// and delete is a guess against an id it does not display.
    pub host_runtime: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum InstalledPluginKind {
    Backend,
    Frontend,
}

/// Decode a stored row into a servable plugin, or `None` if this server cannot
/// serve it — either because the compatibility gate rejects it or because the
/// row does not decode.
///
/// The one *gate* here is the server axis — the plugin's `version` against the
/// binary's own, by (major, minor). It is deliberately the ONLY compatibility
/// question settled at load time: it depends on nothing but the server, so it
/// can be answered once, whereas which host the bundle suits cannot be known
/// until a host asks (`get_frontend_plugins_metadata`).
///
/// A row whose file contents are not valid base64 is dropped with an error
/// rather than panicking. Its bundle is unservable either way, but the caller
/// rebuilds the WHOLE cache from the table, so a panic here would take every
/// other installed plugin down with it — and would do so again on every
/// subsequent change to the table, since the bad row is still there.
fn prepare_frontend_plugin(
    FrontendPluginRow {
        id,
        code,
        entry_point,
        files,
        version,
        host_runtime: HostRuntime(host_runtime),
        ..
    }: FrontendPluginRow,
) -> Option<FrontendPlugin> {
    let version = Version::from_str(&version);
    if !version.is_compatible_by_major_and_minor(&Version::from_package_json()) {
        return None;
    }

    let mut files_content = HashMap::new();
    for FrontendPluginFile {
        file_name,
        file_content_base64,
    } in files.0.into_iter()
    {
        let content = match BASE64_STANDARD.decode(file_content_base64) {
            Ok(content) => content,
            Err(error) => {
                error!(
                    "Frontend plugin {id} ({code}@{version}) not loaded: file {file_name} is not valid base64: {error}"
                );
                return None;
            }
        };

        files_content.insert(file_name, content);
    }

    // Hash all files (sorted by name for stability) so the URL token only
    // changes when the bundle's bytes change.
    let mut hasher = Sha256::new();
    let mut file_names: Vec<&String> = files_content.keys().collect();
    file_names.sort();
    for name in file_names {
        hasher.update(name.as_bytes());
        hasher.update(&files_content[name]);
    }
    let hash = hex::encode(hasher.finalize());

    Some(FrontendPlugin {
        metadata: FrontendPluginMetadata {
            id,
            code,
            version,
            entry_point,
            host_runtime,
            hash,
        },
        files_content,
    })
}

// TODO should really pass through StaticFileService
pub trait PluginServiceTrait: Sync + Send {
    fn installed_plugins(
        &self,
        ctx: &ServiceContext,
    ) -> Result<Vec<InstalledPlugin>, RepositoryError> {
        let mut plugins = Vec::new();

        let backend_repo = BackendPluginRowRepository::new(&ctx.connection);
        for row in backend_repo.all()? {
            plugins.push(InstalledPlugin {
                id: row.id,
                code: row.code,
                version: row.version,
                kind: InstalledPluginKind::Backend,
                types: row
                    .types
                    .0
                    .iter()
                    .filter_map(|t| {
                        serde_json::to_value(t)
                            .ok()
                            .and_then(|v| v.as_str().map(ToString::to_string))
                    })
                    .collect(),
                host_runtime: None,
            });
        }

        let frontend_repo = FrontendPluginRowRepository::new(&ctx.connection);
        for row in frontend_repo.all()? {
            plugins.push(InstalledPlugin {
                id: row.id,
                code: row.code,
                version: row.version,
                kind: InstalledPluginKind::Frontend,
                types: row.types.0,
                host_runtime: Some(row.host_runtime.0),
            });
        }

        Ok(plugins)
    }

    fn get_uploaded_plugin_info(
        &self,
        ctx: &ServiceContext,
        settings: &Settings,
        uploaded_file: UploadedFile,
    ) -> Result<UploadedPluginInfo, GetUploadedPluginInfoError> {
        let bundle: PluginBundle = uploaded_file.as_json_file(settings)?;
        let form_install_preview = preview_form_plugins(&ctx.connection, &bundle.form_plugins)?;
        Ok(UploadedPluginInfo {
            bundle,
            form_install_preview,
        })
    }

    fn reload_all_plugins(&self, ctx: &ServiceContext) -> Result<(), RepositoryError> {
        let repo = BackendPluginRowRepository::new(&ctx.connection);
        for row in repo.all()? {
            PluginInstance::bind(row);
        }

        self.reload_frontend_plugins(ctx)
    }

    /// Rebuild the whole frontend serving cache from the DB and swap it in.
    ///
    /// A rebuild rather than an incremental bind, because the cache now holds
    /// every compatible version of every code and so has no way to reconcile
    /// itself against a delete: nothing in a single changed row says which of
    /// the entries already cached should go. Rebuilding also settles the
    /// question the old incremental path left open (#12169) — an uninstall now
    /// stops the bundle being served at the next processor run, rather than at
    /// the next server restart. The cost is re-decoding and re-hashing every
    /// installed bundle whenever any one of them changes, which is a rare
    /// event over a small number of small files.
    fn reload_frontend_plugins(&self, ctx: &ServiceContext) -> Result<(), RepositoryError> {
        let started = Instant::now();
        let rows = FrontendPluginRowRepository::new(&ctx.connection).all()?;
        let row_count = rows.len();

        let mut rebuilt = HashMap::new();
        for row in rows {
            let Some(plugin) = prepare_frontend_plugin(row) else {
                continue;
            };
            rebuilt.insert(plugin.metadata.id.clone(), plugin);
        }

        let served: Vec<String> = {
            let mut served: Vec<String> = rebuilt
                .values()
                .map(|p| {
                    format!(
                        "{}@{} ({})",
                        p.metadata.code, p.metadata.version, p.metadata.host_runtime,
                    )
                })
                .collect();
            served.sort();
            served
        };

        // Swap under the write lock, so a request either sees the whole old
        // set or the whole new one.
        *ctx.frontend_plugins_cache.0.write().unwrap() = rebuilt;

        info!(
            "Loaded {} of {} installed frontend plugins in {:?}: [{}]",
            served.len(),
            row_count,
            started.elapsed(),
            served.join(", "),
        );

        Ok(())
    }

    fn get_frontend_plugin_file(
        &self,
        ctx: &ServiceContext,
        FrontendPluginFileRequest {
            plugin_id,
            filename,
        }: &FrontendPluginFileRequest,
    ) -> Result<Vec<u8>, FrontendPluginFileRequestError> {
        use FrontendPluginFileRequestError as Error;
        let plugins = ctx.frontend_plugins_cache.0.read().unwrap();

        let plugin = plugins.get(plugin_id).ok_or(Error::CannotFindPluginId)?;

        let file_content = plugin
            .files_content
            .get(filename)
            .ok_or(Error::CannotFindFile)?;

        Ok(file_content.clone())
    }

    /// The installed set as seen by ONE asking host.
    ///
    /// Two narrowings, in this order, and the order is the point:
    ///
    /// 1. Drop the bundles built for a different front end.
    /// 2. Of what is left, keep the highest version per code.
    ///
    /// Doing (2) first — which is what binding used to do — is what made a
    /// second bundle of the same code unservable: the loser was gone before
    /// anyone asked, so no filter here could hand it back. Ties on version are
    /// broken by id purely so the answer is stable.
    ///
    /// (1) is equality on a name and nothing more. Whether a bundle is new
    /// enough for this server is a version question, already answered at load
    /// time; whether it is for this *host* is not a version question at all,
    /// since both hosts run under one server version for the whole rollout.
    /// The server never interprets the name, so a third front end needs no
    /// release here to be served correctly.
    fn get_frontend_plugins_metadata(
        &self,
        ctx: &ServiceContext,
        host_runtime: &str,
    ) -> Vec<FrontendPluginMetadata> {
        let plugins = ctx.frontend_plugins_cache.0.read().unwrap();

        let mut highest_per_code: HashMap<String, FrontendPluginMetadata> = HashMap::new();
        for metadata in plugins.values().map(|p| &p.metadata) {
            if metadata.host_runtime != host_runtime {
                continue;
            }

            match highest_per_code.get(&metadata.code) {
                Some(best) if (&best.version, &best.id) >= (&metadata.version, &metadata.id) => {}
                _ => {
                    highest_per_code.insert(metadata.code.clone(), metadata.clone());
                }
            }
        }

        highest_per_code.into_values().collect()
    }

    fn install_uploaded_plugin(
        &self,
        ctx: &ServiceContext,
        settings: &Settings,
        uploaded_file: UploadedFile,
        form_options: FormInstallOptions,
    ) -> Result<InstalledPluginBundle, InstallUploadedPluginError> {
        let plugin_bundle: PluginBundle = uploaded_file.as_json_file(settings)?;
        let result = ctx
            .connection
            .transaction_sync::<_, InstallUploadedPluginError, _>(|connection| {
                // In the same transaction as the plugin rows, so a refused form
                // plugin leaves its code uninstalled too: forms whose document
                // types the server cannot save are no use.
                let document_types =
                    install_form_plugins(connection, &plugin_bundle.form_plugins, &form_options)?;

                let backend_repo = BackendPluginRowRepository::new(connection);
                let frontend_repo = FrontendPluginRowRepository::new(connection);

                // A row already installed as it is in the bundle is not written
                // again: every write records a changelog row, and sync would
                // re-send the whole base64 bundle to every site.
                for row in plugin_bundle.backend_plugins.clone() {
                    if backend_repo.find_one_by_id(&row.id)?.as_ref() != Some(&row) {
                        backend_repo.upsert_one(row)?;
                    }
                }

                for row in plugin_bundle.frontend_plugins.clone() {
                    if frontend_repo.find_one_by_id(&row.id)?.as_ref() != Some(&row) {
                        frontend_repo.upsert_one(row)?;
                    }
                }

                Ok(InstalledPluginBundle {
                    bundle: plugin_bundle,
                    document_types,
                })
            })
            .map_err(|error| error.to_inner_error())?;

        ctx.processors_trigger
            .trigger_processor(ProcessorType::LoadPlugin);
        Ok(result)
    }

    fn uninstall_plugin(
        &self,
        ctx: &ServiceContext,
        id: &str,
    ) -> Result<UninstallPluginResult, UninstallPluginError> {
        let result = ctx
            .connection
            .transaction_sync::<_, UninstallPluginError, _>(|connection| {
                // Look up in both tables so callers don't need to know the kind.
                let backend_repo = BackendPluginRowRepository::new(connection);
                if let Some(row) = backend_repo.find_one_by_id(id)? {
                    backend_repo.delete(id)?;
                    return Ok(UninstallPluginResult {
                        id: row.id,
                        code: row.code,
                        kind: InstalledPluginKind::Backend,
                    });
                }

                let frontend_repo = FrontendPluginRowRepository::new(connection);
                if let Some(row) = frontend_repo.find_one_by_id(id)? {
                    frontend_repo.delete(id)?;
                    return Ok(UninstallPluginResult {
                        id: row.id,
                        code: row.code,
                        kind: InstalledPluginKind::Frontend,
                    });
                }

                Err(UninstallPluginError::PluginNotFound)
            })
            .map_err(|error| error.to_inner_error())?;

        ctx.processors_trigger
            .trigger_processor(ProcessorType::LoadPlugin);
        Ok(result)
    }

    fn plugin_graphql_query(
        &self,
        store_id: String,
        plugin_code: &str,
        input: serde_json::Value,
    ) -> Result<serde_json::Value, PluginGraphqlQueryError> {
        use PluginGraphqlQueryError as Error;
        let plugin = PluginInstance::get_one_with_code(plugin_code, PluginType::GraphqlQuery)
            .ok_or(Error::NotFound)?;

        Ok(graphql_query::Trait::call(
            &(*plugin),
            graphql_query::Input { store_id, input },
        )?)
    }
}

pub struct PluginService;
impl PluginServiceTrait for PluginService {}

#[cfg(test)]
mod test {
    use crate::{
        UploadedFile, UploadedFileConversionError, UploadedFileJsonError,
        backend_plugin::plugin_provider::PluginBundle,
        static_files::{StaticFileCategory, StaticFileService},
        test_helpers::{ServiceTestContext, setup_all_with_data_and_service_provider},
    };
    use repository::{
        BackendPluginRow, BackendPluginRowRepository, ChangelogCondition, ChangelogRepository,
        ChangelogTableName, CursorAndLimit, FilterBuilder, FrontendPluginFile, FrontendPluginFiles,
        FrontendPluginRow, FrontendPluginRowRepository, FrontendPluginTypes, HostRuntime,
        LEGACY_HOST_RUNTIME, PluginType, PluginTypes, RowActionType,
        mock::{MockData, MockDataInserts},
    };
    use repository::{DocumentRegistryRowRepository, FormSchemaRowRepository};

    use super::{
        FrontendPluginFileRequest, FrontendPluginFileRequestError, GetUploadedPluginInfoError,
        InstallUploadedPluginError, InstalledPluginKind, UninstallPluginError,
        form_plugin::{FormInstallOptions, FormPluginInstallError},
    };

    #[actix_rt::test]
    async fn installed_plugins() {
        let backend_row = BackendPluginRow {
            id: "backend-1".to_string(),
            code: "my_backend_plugin".to_string(),
            version: "1.2.3".to_string(),
            types: PluginTypes(vec![
                PluginType::AverageMonthlyConsumption,
                PluginType::GetConsumption,
            ]),
            ..Default::default()
        };

        let ServiceTestContext {
            service_provider,
            service_context,
            connection,
            ..
        } = setup_all_with_data_and_service_provider(
            "installed_plugins",
            MockDataInserts::none(),
            MockData {
                backend_plugin: vec![backend_row.clone()],
                ..Default::default()
            },
        )
        .await;

        // Insert a frontend plugin directly (no MockData field for frontend plugins)
        let frontend_row = FrontendPluginRow {
            id: "frontend-1".to_string(),
            code: "my_frontend_plugin".to_string(),
            version: "2.0.0".to_string(),
            types: FrontendPluginTypes(vec!["report".to_string(), "dashboard".to_string()]),
            host_runtime: HostRuntime("solid".to_string()),
            ..Default::default()
        };
        FrontendPluginRowRepository::new(&connection)
            .upsert_one(frontend_row.clone())
            .unwrap();

        let mut plugins = service_provider
            .plugin_service
            .installed_plugins(&service_context)
            .unwrap();

        // Sort for deterministic ordering
        plugins.sort_by(|a, b| a.id.cmp(&b.id));

        assert_eq!(plugins.len(), 2);

        let backend = &plugins[0];
        assert_eq!(backend.id, "backend-1");
        assert_eq!(backend.code, "my_backend_plugin");
        assert_eq!(backend.version, "1.2.3");
        assert_eq!(backend.kind, InstalledPluginKind::Backend);
        // Verify serde snake_case formatting, not Rust Debug (e.g. not "AverageMonthlyConsumption")
        assert_eq!(
            backend.types,
            vec!["average_monthly_consumption", "get_consumption"]
        );
        // A backend plugin has no host, and says so rather than borrowing the
        // frontend default.
        assert_eq!(backend.host_runtime, None);

        let frontend = &plugins[1];
        assert_eq!(frontend.id, "frontend-1");
        assert_eq!(frontend.code, "my_frontend_plugin");
        assert_eq!(frontend.version, "2.0.0");
        assert_eq!(frontend.kind, InstalledPluginKind::Frontend);
        assert_eq!(frontend.types, vec!["report", "dashboard"]);
        assert_eq!(frontend.host_runtime.as_deref(), Some("solid"));
    }

    /// The listing exists to be acted on — its rows are what an admin picks
    /// from when uninstalling. Two bundles of one plugin can share a code AND a
    /// version, so the host fields are the only thing that tells the pair
    /// apart.
    #[actix_rt::test]
    async fn installed_plugins_distinguishes_bundles_of_one_code() {
        let ServiceTestContext {
            service_provider,
            service_context,
            connection,
            ..
        } = setup_all_with_data_and_service_provider(
            "installed_plugins_distinguishes_bundles_of_one_code",
            MockDataInserts::none(),
            MockData::default(),
        )
        .await;

        let repo = FrontendPluginRowRepository::new(&connection);
        repo.upsert_one(civ_bundle("react", "3.0.0", "react"))
            .unwrap();
        repo.upsert_one(civ_bundle("solid", "3.0.0", "solid"))
            .unwrap();

        let mut plugins = service_provider
            .plugin_service
            .installed_plugins(&service_context)
            .unwrap();
        plugins.sort_by(|a, b| a.id.cmp(&b.id));

        // Same code, same version — every other listed field is identical.
        let runtimes: Vec<Option<&str>> =
            plugins.iter().map(|p| p.host_runtime.as_deref()).collect();
        assert_eq!(runtimes, vec![Some("react"), Some("solid")]);
    }

    #[actix_rt::test]
    async fn install_uploaded_plugin() {
        let first = BackendPluginRow {
            id: "first".to_string(),
            ..Default::default()
        };

        let ServiceTestContext {
            service_provider,
            service_context,
            settings,
            connection,
            ..
        } = setup_all_with_data_and_service_provider(
            "install_uploaded_plugin",
            MockDataInserts::none(),
            MockData {
                backend_plugin: vec![
                    first.clone(),
                    BackendPluginRow {
                        id: "second".to_string(),
                        ..Default::default()
                    },
                ],
                ..Default::default()
            },
        )
        .await;
        // Encoded "nothing here"
        let nothing_here = "bm90aGluZyBoZXJl".to_string();

        // TODO static files service should really be in service provider or somewhere it can be reached without going through settings

        // Save bundle file
        let file_service = StaticFileService::new(&settings.server.base_dir).unwrap();
        let test_bundle = PluginBundle {
            backend_plugins: vec![BackendPluginRow {
                // Encoded "nothing here"
                bundle_base64: nothing_here.clone(),
                id: "second".to_string(),
                ..Default::default()
            }],
            ..Default::default()
        };
        let bundle_stringified = serde_json::to_string(&test_bundle).unwrap();

        let file = file_service
            .store_file(
                "test_install_uploaded_plugin",
                StaticFileCategory::Temporary("test_user".to_string()),
                bundle_stringified.as_bytes(),
            )
            .unwrap();

        service_provider
            .plugin_service
            .install_uploaded_plugin(
                &service_context,
                &settings,
                UploadedFile {
                    file_id: file.id,
                    user_id: "test_user".to_string(),
                },
                FormInstallOptions::default(),
            )
            .unwrap();

        // Make sure only "second" was replaced with new bundle_base64
        let result = BackendPluginRowRepository::new(&connection).all().unwrap();
        assert_eq!(
            result,
            vec![
                first,
                BackendPluginRow {
                    bundle_base64: nothing_here.clone(),
                    ..result[1].clone()
                }
            ]
        )
    }

    /// Another user's upload isn't found, so it can't be previewed or installed and writes
    /// nothing; the uploader's own is found.
    #[actix_rt::test]
    async fn another_users_upload_is_not_found() {
        let ServiceTestContext {
            service_provider,
            service_context,
            settings,
            connection,
            ..
        } = setup_all_with_data_and_service_provider(
            "plugin_another_users_upload",
            MockDataInserts::none(),
            MockData::default(),
        )
        .await;
        let bundle = PluginBundle {
            backend_plugins: vec![BackendPluginRow {
                id: "uploaded".to_string(),
                // Encoded "nothing here"
                bundle_base64: "bm90aGluZyBoZXJl".to_string(),
                ..Default::default()
            }],
            ..Default::default()
        };
        let file = StaticFileService::new(&settings.server.base_dir)
            .unwrap()
            .store_file(
                "bundle.json",
                StaticFileCategory::Temporary("uploader".to_string()),
                serde_json::to_string(&bundle).unwrap().as_bytes(),
            )
            .unwrap();
        let upload = |user_id: &str| UploadedFile {
            file_id: file.id.clone(),
            user_id: user_id.to_string(),
        };
        let not_found = |error: &UploadedFileJsonError| {
            matches!(
                error,
                UploadedFileJsonError::UploadedFileConversionError(
                    UploadedFileConversionError::FileNotFound
                )
            )
        };
        let plugins = &service_provider.plugin_service;

        let previewed = plugins
            .get_uploaded_plugin_info(&service_context, &settings, upload("someone_else"))
            .err();
        assert!(
            matches!(&previewed, Some(GetUploadedPluginInfoError::UploadedFileJsonError(error)) if not_found(error)),
            "{previewed:?}"
        );
        let installed = plugins
            .install_uploaded_plugin(
                &service_context,
                &settings,
                upload("someone_else"),
                FormInstallOptions::default(),
            )
            .err();
        assert!(
            matches!(&installed, Some(InstallUploadedPluginError::UploadedFileJsonError(error)) if not_found(error)),
            "{installed:?}"
        );
        assert!(
            BackendPluginRowRepository::new(&connection)
                .all()
                .unwrap()
                .is_empty()
        );

        assert!(
            plugins
                .get_uploaded_plugin_info(&service_context, &settings, upload("uploader"))
                .is_ok()
        );
    }

    /// A bundle in the format frontend/scripts/build-plugins.mjs packs, through
    /// the upload path the CLI uses.
    #[actix_rt::test]
    async fn install_uploaded_form_plugin() {
        let ServiceTestContext {
            service_provider,
            service_context,
            settings,
            connection,
            ..
        } = setup_all_with_data_and_service_provider(
            "install_uploaded_form_plugin",
            MockDataInserts::none()
                .units()
                .items()
                .names()
                .stores()
                .name_store_joins()
                .full_master_lists()
                .contexts()
                .programs(),
            MockData::default(),
        )
        .await;
        let file_service = StaticFileService::new(&settings.server.base_dir).unwrap();
        let upload = |name: &str, contents: &str| UploadedFile {
            file_id: file_service
                .store_file(
                    name,
                    StaticFileCategory::Temporary("test_user".to_string()),
                    contents.as_bytes(),
                )
                .unwrap()
                .id,
            user_id: "test_user".to_string(),
        };

        let installed = service_provider
            .plugin_service
            .install_uploaded_plugin(
                &service_context,
                &settings,
                upload(
                    "form_plugin_bundle",
                    include_str!("test_fixtures/form_plugin_bundle.json"),
                ),
                FormInstallOptions {
                    programs: [("demo".to_string(), "program_a".to_string())].into(),
                    ..Default::default()
                },
            )
            .unwrap();

        let entries: Vec<_> = installed
            .document_types
            .iter()
            .map(|d| (d.document_type.as_str(), d.context_id.as_str()))
            .collect();
        assert_eq!(
            entries,
            vec![("Patient", "Patient"), ("DemoEncounter", "program_a")]
        );
        let encounter = DocumentRegistryRowRepository::new(&connection)
            .find_one_by_id("demo_program_DemoEncounter")
            .unwrap()
            .unwrap();
        assert_eq!(
            encounter.form_schema_id.as_deref(),
            Some("demo_program_DemoEncounter_v2_cccccccccccc")
        );
        assert!(encounter.config.unwrap().contains("followUpStatus"));

        // A second plugin claiming an owned type is refused, and nothing of it
        // is installed: not its registry entry, its schema, nor its code. Its
        // first type, RivalVisit, is new and is written before DemoEncounter
        // is refused, so its absence shows the refusal rolls back what the
        // install had already written.
        let error = service_provider
            .plugin_service
            .install_uploaded_plugin(
                &service_context,
                &settings,
                upload(
                    "rival_form_plugin_bundle",
                    include_str!("test_fixtures/rival_form_plugin_bundle.json"),
                ),
                FormInstallOptions {
                    programs: [("hiv".to_string(), "program_b".to_string())].into(),
                    ..Default::default()
                },
            )
            .err()
            .unwrap();

        assert!(
            matches!(
                &error,
                InstallUploadedPluginError::FormPlugin(FormPluginInstallError::OwnedByAnotherPlugin { owner, .. })
                    if owner == "demo_program"
            ),
            "{:?}",
            error
        );
        assert_eq!(
            FrontendPluginRowRepository::new(&connection)
                .find_one_by_id("frontend_rival_solid_1_0_0")
                .unwrap(),
            None
        );
        assert_eq!(
            FormSchemaRowRepository::new(&connection)
                .find_one_by_id("rival_DemoEncounter_v1_dddddddddddd")
                .unwrap(),
            None
        );
        assert_eq!(
            FormSchemaRowRepository::new(&connection)
                .find_one_by_id("rival_RivalVisit_v1_eeeeeeeeeeee")
                .unwrap(),
            None
        );
        assert_eq!(
            DocumentRegistryRowRepository::new(&connection)
                .find_many_by_document_type("RivalVisit")
                .unwrap(),
            vec![]
        );
    }

    /// Re-installing a bundle exactly as installed writes nothing anywhere, so
    /// sync has nothing to send on: not the schemas or registry entries, and not
    /// the plugin's own row with its base64 files.
    #[actix_rt::test]
    async fn reinstalling_an_unchanged_bundle_writes_nothing() {
        let ServiceTestContext {
            service_provider,
            service_context,
            settings,
            connection,
            ..
        } = setup_all_with_data_and_service_provider(
            "reinstalling_an_unchanged_bundle_writes_nothing",
            MockDataInserts::none()
                .units()
                .items()
                .names()
                .stores()
                .name_store_joins()
                .full_master_lists()
                .contexts()
                .programs(),
            MockData::default(),
        )
        .await;
        let file_service = StaticFileService::new(&settings.server.base_dir).unwrap();
        let install = |name: &str| {
            let file = file_service
                .store_file(
                    name,
                    StaticFileCategory::Temporary("test_user".to_string()),
                    include_str!("test_fixtures/form_plugin_bundle.json").as_bytes(),
                )
                .unwrap();
            service_provider
                .plugin_service
                .install_uploaded_plugin(
                    &service_context,
                    &settings,
                    UploadedFile {
                        file_id: file.id,
                        user_id: "test_user".to_string(),
                    },
                    FormInstallOptions {
                        programs: [("demo".to_string(), "program_a".to_string())].into(),
                        ..Default::default()
                    },
                )
                .unwrap()
        };

        install("first_install");
        assert_eq!(
            FormSchemaRowRepository::new(&connection)
                .find_one_by_id("demo_program_DemoEncounter_v2_cccccccccccc")
                .unwrap()
                .unwrap()
                .ui_schema,
            serde_json::json!({ "type": "VerticalLayout", "elements": [] })
        );

        let changelog = ChangelogRepository::new(&connection);
        let cursor = changelog.max_cursor().unwrap();
        install("second_install");

        let written = changelog
            .query(
                ChangelogCondition::True(),
                CursorAndLimit {
                    cursor: cursor as i64,
                    limit: i64::MAX,
                },
            )
            .unwrap()
            .rows;
        assert!(written.is_empty(), "{:?}", written);
    }

    #[actix_rt::test]
    async fn uninstall_plugin() {
        let backend_row = BackendPluginRow {
            id: "backend-to-delete".to_string(),
            code: "doomed_backend".to_string(),
            version: "1.0.0".to_string(),
            ..Default::default()
        };
        let frontend_row = FrontendPluginRow {
            id: "frontend-to-delete".to_string(),
            code: "doomed_frontend".to_string(),
            version: "1.0.0".to_string(),
            types: FrontendPluginTypes(vec!["report".to_string()]),
            ..Default::default()
        };

        let ServiceTestContext {
            service_provider,
            service_context,
            connection,
            ..
        } = setup_all_with_data_and_service_provider(
            "uninstall_plugin",
            MockDataInserts::none(),
            MockData {
                backend_plugin: vec![backend_row.clone()],
                ..Default::default()
            },
        )
        .await;
        FrontendPluginRowRepository::new(&connection)
            .upsert_one(frontend_row.clone())
            .unwrap();

        let changelog_repo = ChangelogRepository::new(&connection);
        // Cursor after the upserts so we only inspect changelog rows produced
        // by the uninstall_plugin calls below.
        let cursor_before_uninstall = changelog_repo
            .query(
                ChangelogCondition::True(),
                CursorAndLimit {
                    cursor: 0,
                    limit: i64::MAX,
                },
            )
            .unwrap()
            .rows
            .last()
            .map(|r| r.cursor)
            .unwrap_or(0);

        // Backend
        let backend_result = service_provider
            .plugin_service
            .uninstall_plugin(&service_context, &backend_row.id)
            .unwrap();
        assert_eq!(backend_result.id, backend_row.id);
        assert_eq!(backend_result.code, backend_row.code);
        assert_eq!(backend_result.kind, InstalledPluginKind::Backend);
        assert_eq!(
            BackendPluginRowRepository::new(&connection)
                .find_one_by_id(&backend_row.id)
                .unwrap(),
            None
        );

        // Frontend
        let frontend_result = service_provider
            .plugin_service
            .uninstall_plugin(&service_context, &frontend_row.id)
            .unwrap();
        assert_eq!(frontend_result.id, frontend_row.id);
        assert_eq!(frontend_result.code, frontend_row.code);
        assert_eq!(frontend_result.kind, InstalledPluginKind::Frontend);
        assert_eq!(
            FrontendPluginRowRepository::new(&connection)
                .find_one_by_id(&frontend_row.id)
                .unwrap(),
            None
        );

        // Each uninstall must have produced exactly one Delete-action changelog
        // row (and no Upsert rows) for its table.
        let backend_changelogs = changelog_repo
            .query(
                ChangelogCondition::table_name::equal(ChangelogTableName::BackendPlugin),
                CursorAndLimit {
                    cursor: cursor_before_uninstall,
                    limit: i64::MAX,
                },
            )
            .unwrap()
            .rows;
        let backend_new: Vec<_> = backend_changelogs
            .into_iter()
            .filter(|c| c.cursor > cursor_before_uninstall && c.record_id == backend_row.id)
            .collect();
        assert_eq!(backend_new.len(), 1);
        assert_eq!(backend_new[0].row_action, RowActionType::Delete);

        let frontend_changelogs = changelog_repo
            .query(
                ChangelogCondition::table_name::equal(ChangelogTableName::FrontendPlugin),
                CursorAndLimit {
                    cursor: cursor_before_uninstall,
                    limit: i64::MAX,
                },
            )
            .unwrap()
            .rows;
        let frontend_new: Vec<_> = frontend_changelogs
            .into_iter()
            .filter(|c| c.cursor > cursor_before_uninstall && c.record_id == frontend_row.id)
            .collect();
        assert_eq!(frontend_new.len(), 1);
        assert_eq!(frontend_new[0].row_action, RowActionType::Delete);

        // Unknown id surfaces as PluginNotFound, not as a silent no-op.
        let err = service_provider
            .plugin_service
            .uninstall_plugin(&service_context, "no-such-plugin")
            .unwrap_err();
        assert!(matches!(err, UninstallPluginError::PluginNotFound));
    }

    /// One bundle of `civ_plugins`, as installed. `host_runtime` is the axis
    /// under test — which front end the bundle is for.
    fn civ_bundle(id: &str, version: &str, host_runtime: &str) -> FrontendPluginRow {
        FrontendPluginRow {
            id: id.to_string(),
            code: "civ_plugins".to_string(),
            version: version.to_string(),
            // Both bundles' entry file is named after the code — which is why
            // the file route cannot be keyed on the code.
            entry_point: "civ_plugins.js".to_string(),
            types: FrontendPluginTypes(vec!["prescriptionPaymentForm".to_string()]),
            files: FrontendPluginFiles(vec![FrontendPluginFile {
                file_name: "civ_plugins.js".to_string(),
                // Encoded "nothing here"
                file_content_base64: "bm90aGluZyBoZXJl".to_string(),
            }]),
            host_runtime: HostRuntime(host_runtime.to_string()),
        }
    }

    fn discovered_ids(
        service_provider: &crate::service_provider::ServiceProvider,
        ctx: &crate::service_provider::ServiceContext,
        host_runtime: &str,
    ) -> Vec<String> {
        let mut ids: Vec<String> = service_provider
            .plugin_service
            .get_frontend_plugins_metadata(ctx, host_runtime)
            .into_iter()
            .map(|m| m.id)
            .collect();
        ids.sort();
        ids
    }

    /// The whole point of the issue: one server, one `frontend_plugin` set,
    /// two hosts live at once, and each is handed the bundle it can load.
    #[actix_rt::test]
    async fn frontend_plugins_are_served_per_asking_host() {
        let ServiceTestContext {
            service_provider,
            service_context,
            connection,
            ..
        } = setup_all_with_data_and_service_provider(
            "frontend_plugins_are_served_per_asking_host",
            MockDataInserts::none(),
            MockData::default(),
        )
        .await;

        let repo = FrontendPluginRowRepository::new(&connection);
        // The React bundle in the field.
        repo.upsert_one(civ_bundle("react", "1.0.1", "react"))
            .unwrap();
        // The SolidJS bundle, numbered on the server's current major so a 2.x
        // server would refuse it outright.
        repo.upsert_one(civ_bundle("solid", "3.0.0", "solid"))
            .unwrap();
        // A runtime this server has never heard of, at the SAME version as the
        // SolidJS bundle — the version alone must not be enough to match.
        repo.upsert_one(civ_bundle("vanilla", "3.0.0", "vanilla"))
            .unwrap();
        // Built for a server this binary is older than — never servable at all.
        repo.upsert_one(civ_bundle("too_new_for_server", "99.0.0", "solid"))
            .unwrap();

        service_provider
            .plugin_service
            .reload_frontend_plugins(&service_context)
            .unwrap();

        // The React UI is answered with the React bundle only — never the ESM
        // ones it cannot evaluate, even though they are the higher version.
        assert_eq!(
            discovered_ids(&service_provider, &service_context, LEGACY_HOST_RUNTIME),
            vec!["react".to_string()]
        );

        // The SolidJS front end declares itself and is answered with its own
        // bundle: not the React one, and — the point of the runtime field —
        // not the `vanilla` bundle, which is for a different host at the very
        // same version and would otherwise be indistinguishable.
        assert_eq!(
            discovered_ids(&service_provider, &service_context, "solid"),
            vec!["solid".to_string()]
        );

        // And the reverse: a host the server knows nothing about is served its
        // own bundles, with no server change required to teach it the name.
        assert_eq!(
            discovered_ids(&service_provider, &service_context, "vanilla"),
            vec!["vanilla".to_string()]
        );

        // A host with nothing installed for it gets nothing, rather than
        // another host's bundles.
        assert_eq!(
            discovered_ids(&service_provider, &service_context, "no_bundles_for_me"),
            Vec::<String>::new()
        );

        // Every live bundle is addressable, despite sharing an entry filename.
        for id in ["react", "solid", "vanilla"] {
            assert_eq!(
                service_provider
                    .plugin_service
                    .get_frontend_plugin_file(
                        &service_context,
                        &FrontendPluginFileRequest {
                            plugin_id: id.to_string(),
                            filename: "civ_plugins.js".to_string(),
                        }
                    )
                    .unwrap(),
                b"nothing here".to_vec()
            );
        }

        // The server-axis gate is still applied at load time, so a bundle for
        // a newer server is not merely hidden — it was never cached.
        assert!(matches!(
            service_provider.plugin_service.get_frontend_plugin_file(
                &service_context,
                &FrontendPluginFileRequest {
                    plugin_id: "too_new_for_server".to_string(),
                    filename: "civ_plugins.js".to_string(),
                }
            ),
            Err(FrontendPluginFileRequestError::CannotFindPluginId)
        ));
    }

    /// Among the bundles a host CAN load, the highest version still wins —
    /// keeping every version in the cache widened what discovery may choose
    /// from, it did not stop it choosing.
    #[actix_rt::test]
    async fn highest_version_wins_within_one_host() {
        let ServiceTestContext {
            service_provider,
            service_context,
            connection,
            ..
        } = setup_all_with_data_and_service_provider(
            "highest_version_wins_within_one_host",
            MockDataInserts::none(),
            MockData::default(),
        )
        .await;

        let repo = FrontendPluginRowRepository::new(&connection);
        repo.upsert_one(civ_bundle("solid_older", "3.0.0", "solid"))
            .unwrap();
        repo.upsert_one(civ_bundle("solid_newer", "3.0.2", "solid"))
            .unwrap();
        repo.upsert_one(civ_bundle("react_older", "1.0.0", "react"))
            .unwrap();
        repo.upsert_one(civ_bundle("react_newer", "1.0.1", "react"))
            .unwrap();

        service_provider
            .plugin_service
            .reload_frontend_plugins(&service_context)
            .unwrap();

        assert_eq!(
            discovered_ids(&service_provider, &service_context, LEGACY_HOST_RUNTIME),
            vec!["react_newer".to_string()]
        );
        assert_eq!(
            discovered_ids(&service_provider, &service_context, "solid"),
            vec!["solid_newer".to_string()]
        );
    }

    /// Uninstalling a bundle stops it being served without a restart — the
    /// cache is rebuilt from the DB rather than added to.
    #[actix_rt::test]
    async fn uninstall_stops_serving_without_a_restart() {
        let ServiceTestContext {
            service_provider,
            service_context,
            connection,
            ..
        } = setup_all_with_data_and_service_provider(
            "uninstall_stops_serving_without_a_restart",
            MockDataInserts::none(),
            MockData::default(),
        )
        .await;

        let repo = FrontendPluginRowRepository::new(&connection);
        repo.upsert_one(civ_bundle("react", "1.0.1", "react"))
            .unwrap();
        repo.upsert_one(civ_bundle("solid", "3.0.0", "solid"))
            .unwrap();

        service_provider
            .plugin_service
            .reload_frontend_plugins(&service_context)
            .unwrap();

        service_provider
            .plugin_service
            .uninstall_plugin(&service_context, "solid")
            .unwrap();
        service_provider
            .plugin_service
            .reload_frontend_plugins(&service_context)
            .unwrap();

        assert_eq!(
            discovered_ids(&service_provider, &service_context, "solid"),
            Vec::<String>::new()
        );
        // The sibling bundle for the other host is untouched.
        assert_eq!(
            discovered_ids(&service_provider, &service_context, LEGACY_HOST_RUNTIME),
            vec!["react".to_string()]
        );
        assert!(matches!(
            service_provider.plugin_service.get_frontend_plugin_file(
                &service_context,
                &FrontendPluginFileRequest {
                    plugin_id: "solid".to_string(),
                    filename: "civ_plugins.js".to_string(),
                }
            ),
            Err(FrontendPluginFileRequestError::CannotFindPluginId)
        ));
    }

    /// A row whose file content will not decode costs its own plugin and
    /// nothing else. Because the cache is rebuilt whole from the table, the
    /// alternative is that one unreadable row ends frontend plugin serving
    /// altogether — and does so again on every later change to the table.
    #[actix_rt::test]
    async fn a_corrupt_bundle_does_not_take_the_cache_down() {
        let ServiceTestContext {
            service_provider,
            service_context,
            connection,
            ..
        } = setup_all_with_data_and_service_provider(
            "a_corrupt_bundle_does_not_take_the_cache_down",
            MockDataInserts::none(),
            MockData::default(),
        )
        .await;

        let mut corrupt = civ_bundle("corrupt", "3.0.1", "solid");
        corrupt.files = FrontendPluginFiles(vec![FrontendPluginFile {
            file_name: "civ_plugins.js".to_string(),
            file_content_base64: "not base64 at all!".to_string(),
        }]);

        let repo = FrontendPluginRowRepository::new(&connection);
        repo.upsert_one(corrupt).unwrap();
        // Lower version than the corrupt row, so it can only be discovered if
        // the corrupt one was dropped rather than merely outranked.
        repo.upsert_one(civ_bundle("solid", "3.0.0", "solid"))
            .unwrap();

        service_provider
            .plugin_service
            .reload_frontend_plugins(&service_context)
            .unwrap();

        assert_eq!(
            discovered_ids(&service_provider, &service_context, "solid"),
            vec!["solid".to_string()]
        );
        assert_eq!(
            service_provider
                .plugin_service
                .get_frontend_plugin_file(
                    &service_context,
                    &FrontendPluginFileRequest {
                        plugin_id: "solid".to_string(),
                        filename: "civ_plugins.js".to_string(),
                    }
                )
                .unwrap(),
            b"nothing here".to_vec()
        );
        assert!(matches!(
            service_provider.plugin_service.get_frontend_plugin_file(
                &service_context,
                &FrontendPluginFileRequest {
                    plugin_id: "corrupt".to_string(),
                    filename: "civ_plugins.js".to_string(),
                }
            ),
            Err(FrontendPluginFileRequestError::CannotFindPluginId)
        ));
    }
}
