use anyhow::Context;
use chrono::{NaiveDate, NaiveDateTime, Utc};
use repository::{
    ChangelogRow, ChangelogTableName, GenderType, KeyType, KeyValueStoreRepository, NameRow,
    NameRowDelete, NameRowRepository, NameRowType, Row, StorageConnection, SyncBufferRow,
};
use util::sync_serde::{
    date_option_to_isostring, empty_str_as_option, empty_str_as_option_string, zero_date_as_option,
};

use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

use crate::sync::{
    CentralServerConfig,
    central_mapping_custom_fields::{keys, legacy_owned_keys_for_scopes},
    translations::currency::CurrencyTranslation,
};

use super::{
    FkField, PullTranslateResult, PushTranslateResult, SyncTranslation,
    ToSyncRecordTranslationType,
    utils::{LegacyCustomFieldsBuilder, merge_legacy_custom_fields, skip_name_relay_to_legacy},
};

/// `custom_fields` keys the legacy OG→OMS name import owns (derived from
/// `[name]custom1/2/3` and `[name]category1_ID..category6_ID`). On a v5 re-import
/// these are refreshed from OG; every other key in the blob (e.g. OMS-authored
/// patient custom-field edits) is preserved. See [`merge_legacy_custom_fields`].
///
/// The category keys are editable on patients (the first editable OPTIONs); like
/// `custom_1/2/3` they remain OG-owned, so a re-pull of a changed OG record
/// refreshes them — last-writer-wins, identical to the custom fields. Push-back
/// to OG is live for rows central relays (rows authored on this server or on a
/// V7 site, see `skip_name_relay_to_legacy`).
/// Derived from the mapping registry rather than retyped, so there is one list of
/// OG-owned keys (`central_mapping_custom_fields`) instead of a copy here to drift
/// out of step with it. Every name mapping definition is seeded onto all three name
/// scopes, so their union *is* the name importer's owned set.
///
/// (`custom_field.key` is globally unique, so the name category dimensions are
/// prefixed `name_category*` — item already owns `category2`/`category3`.)
///
/// Computed once: the registry is rebuilt on each call and the import reads this
/// per name row.
static LEGACY_NAME_OWNED_KEYS: LazyLock<Vec<&'static str>> =
    LazyLock::new(|| legacy_owned_keys_for_scopes(&["customer", "supplier", "patient"]));

#[derive(Deserialize, Serialize, Debug, PartialEq)]
pub enum LegacyNameRowType {
    #[serde(rename = "facility")]
    Facility,
    #[serde(rename = "patient")]
    Patient,
    #[serde(rename = "build")]
    Build,
    #[serde(rename = "invad")]
    Invad,
    #[serde(rename = "repack")]
    Repack,
    #[serde(rename = "store")]
    Store,

    #[serde(other)]
    Others,
}

/// Build the `name.custom_fields` JSONB from legacy `[name]custom1/2/3` fields.
///
/// All three are TEXT custom fields, so they go through the shared
/// [`LegacyCustomFieldsBuilder`], which omits empty values and returns `None` when
/// every field is absent (untouched rows stay NULL rather than carrying `{}`).
///
/// Keys match the central mapping custom field seeder (`central_mapping_custom_fields`):
/// snake_case `custom_1`/`custom_2`/`custom_3` on the OMS side, decoupled from
/// the 4D column names (`custom1` etc.) via this mapping.
fn build_legacy_custom_fields(legacy: &LegacyNameRow) -> Option<serde_json::Value> {
    LegacyCustomFieldsBuilder::new()
        .text(keys::NAME_CUSTOM_1, legacy.custom_1.as_deref())
        .text(keys::NAME_CUSTOM_2, legacy.custom_2.as_deref())
        .text(keys::NAME_CUSTOM_3, legacy.custom_3.as_deref())
        // Name categories 1–6 as OPTIONs (parallel to item categories). 4D gives
        // a name one leaf id per dimension; stored as the option id so the client
        // resolves it against the `custom_field_option` rows authored by the name
        // category import. See central_mapping_custom_fields (`NAME_CATEGORY_*`).
        .option(keys::NAME_CATEGORY_1, legacy.category1_id.as_deref())
        .option(keys::NAME_CATEGORY_2, legacy.category2_id.as_deref())
        .option(keys::NAME_CATEGORY_3, legacy.category3_id.as_deref())
        .option(keys::NAME_CATEGORY_4, legacy.category4_id.as_deref())
        .option(keys::NAME_CATEGORY_5, legacy.category5_id.as_deref())
        .option(keys::NAME_CATEGORY_6, legacy.category6_id.as_deref())
        .build()
}

/// Inverse of [`build_legacy_custom_fields`]: read a single legacy custom-field
/// value out of `custom_fields` for the v5 push back to OG. custom1/2/3 are TEXT,
/// so only string values are returned; an absent or non-string key yields `None`.
fn legacy_value_from_custom_fields(
    custom_fields: &Option<serde_json::Value>,
    key: &str,
) -> Option<String> {
    custom_fields
        .as_ref()?
        .as_object()?
        .get(key)?
        .as_str()
        .map(str::to_string)
}

impl LegacyNameRowType {
    fn to_name_type(&self) -> NameRowType {
        match self {
            LegacyNameRowType::Facility => NameRowType::Facility,
            LegacyNameRowType::Patient => NameRowType::Patient,
            LegacyNameRowType::Build => NameRowType::Build,
            LegacyNameRowType::Invad => NameRowType::Invad,
            LegacyNameRowType::Repack => NameRowType::Repack,
            LegacyNameRowType::Store => NameRowType::Store,
            LegacyNameRowType::Others => NameRowType::Others,
        }
    }
}

#[allow(non_snake_case)]
#[derive(Deserialize, Serialize)]
pub struct LegacyNameRow {
    #[serde(rename = "ID")]
    pub id: String,

    pub name: String,
    pub code: String,
    pub r#type: LegacyNameRowType,

    #[serde(rename = "customer")]
    pub is_customer: bool,

    #[serde(rename = "supplier")]
    pub is_supplier: bool,

    #[serde(deserialize_with = "empty_str_as_option_string")]
    pub supplying_store_id: Option<String>,

    #[serde(deserialize_with = "empty_str_as_option_string")]
    #[serde(rename = "first")]
    pub first_name: Option<String>,

    #[serde(deserialize_with = "empty_str_as_option_string")]
    #[serde(rename = "last")]
    pub last_name: Option<String>,

    pub female: bool,

    #[serde(deserialize_with = "zero_date_as_option")]
    #[serde(serialize_with = "date_option_to_isostring")]
    pub date_of_birth: Option<NaiveDate>,

    #[serde(deserialize_with = "empty_str_as_option_string")]
    pub phone: Option<String>,

    #[serde(deserialize_with = "empty_str_as_option_string")]
    #[serde(rename = "charge code")]
    pub charge_code: Option<String>,

    #[serde(deserialize_with = "empty_str_as_option_string")]
    pub comment: Option<String>,

    #[serde(deserialize_with = "empty_str_as_option_string")]
    pub country: Option<String>,

    #[serde(deserialize_with = "empty_str_as_option_string")]
    #[serde(rename = "bill_address1")]
    pub address1: Option<String>,

    #[serde(deserialize_with = "empty_str_as_option_string")]
    #[serde(rename = "bill_address2")]
    pub address2: Option<String>,

    #[serde(deserialize_with = "empty_str_as_option_string")]
    pub email: Option<String>,

    #[serde(deserialize_with = "empty_str_as_option_string")]
    #[serde(rename = "url")]
    pub website: Option<String>,

    #[serde(rename = "manufacturer")]
    pub is_manufacturer: bool,

    #[serde(rename = "donor")]
    pub is_donor: bool,

    #[serde(rename = "hold")]
    pub on_hold: bool,

    #[serde(rename = "NEXT_OF_KIN_ID")]
    #[serde(deserialize_with = "empty_str_as_option")]
    pub next_of_kin_id: Option<String>,

    #[serde(rename = "next_of_kin_relative")]
    #[serde(deserialize_with = "empty_str_as_option")]
    pub next_of_kin_name: Option<String>,

    #[serde(deserialize_with = "zero_date_as_option")]
    #[serde(serialize_with = "date_option_to_isostring")]
    pub created_date: Option<NaiveDate>,

    #[serde(deserialize_with = "empty_str_as_option")]
    pub national_health_number: Option<String>,

    #[serde(rename = "isDeceased")]
    pub is_deceased: bool,

    #[serde(rename = "om_created_datetime")]
    #[serde(deserialize_with = "empty_str_as_option")]
    pub created_datetime: Option<NaiveDateTime>,

    #[serde(rename = "om_gender")]
    #[serde(deserialize_with = "empty_str_as_option")]
    pub gender: Option<GenderType>,

    #[serde(default)]
    #[serde(rename = "om_date_of_death")]
    #[serde(deserialize_with = "zero_date_as_option")]
    #[serde(serialize_with = "date_option_to_isostring")]
    pub date_of_death: Option<NaiveDate>,

    #[serde(default)]
    pub custom_data: Option<serde_json::Value>,

    // Legacy 4D `[name]custom1/2/3` columns. Field names use snake_case (Rust
    // convention) and serde rename pins the wire name to the 4D column name.
    // TODO: when we widen this beyond custom1/2/3, consider #[serde(flatten)]
    // into a HashMap and filter by custom field scope at translate time.
    #[serde(
        default,
        rename = "custom1",
        deserialize_with = "empty_str_as_option_string"
    )]
    pub custom_1: Option<String>,
    #[serde(
        default,
        rename = "custom2",
        deserialize_with = "empty_str_as_option_string"
    )]
    pub custom_2: Option<String>,
    #[serde(
        default,
        rename = "custom3",
        deserialize_with = "empty_str_as_option_string"
    )]
    pub custom_3: Option<String>,

    // Legacy 4D `[name]category1_ID..category6_ID` columns — six independent
    // category dimensions, each storing a leaf id. Imported as OPTION props
    // (`build_legacy_custom_fields`); category1 is hierarchical, 2–6 flat.
    #[serde(
        default,
        rename = "category1_ID",
        deserialize_with = "empty_str_as_option_string"
    )]
    pub category1_id: Option<String>,
    #[serde(
        default,
        rename = "category2_ID",
        deserialize_with = "empty_str_as_option_string"
    )]
    pub category2_id: Option<String>,
    #[serde(
        default,
        rename = "category3_ID",
        deserialize_with = "empty_str_as_option_string"
    )]
    pub category3_id: Option<String>,
    #[serde(
        default,
        rename = "category4_ID",
        deserialize_with = "empty_str_as_option_string"
    )]
    pub category4_id: Option<String>,
    #[serde(
        default,
        rename = "category5_ID",
        deserialize_with = "empty_str_as_option_string"
    )]
    pub category5_id: Option<String>,
    #[serde(
        default,
        rename = "category6_ID",
        deserialize_with = "empty_str_as_option_string"
    )]
    pub category6_id: Option<String>,

    #[serde(default)]
    #[serde(rename = "HSH_code")]
    #[serde(deserialize_with = "empty_str_as_option_string")]
    pub hsh_code: Option<String>,

    #[serde(default)]
    #[serde(rename = "HSH_name")]
    #[serde(deserialize_with = "empty_str_as_option_string")]
    pub hsh_name: Option<String>,

    /// The HSH organisation the name is linked to
    #[serde(default)]
    #[serde(rename = "HSH_ID")]
    #[serde(deserialize_with = "empty_str_as_option_string")]
    pub hsh_id: Option<String>,

    #[serde(default)]
    pub margin: Option<f64>,

    #[serde(default)]
    #[serde(rename = "freightfac")]
    pub freight_factor: Option<f64>,

    #[serde(default)]
    #[serde(rename = "currency_ID")]
    #[serde(deserialize_with = "empty_str_as_option_string")]
    pub currency_id: Option<String>,

    // OG's soft delete
    #[serde(default)]
    pub is_deleted: bool,
}
// Needs to be added to all_translators()
#[deny(dead_code)]
pub(crate) fn boxed() -> Box<dyn SyncTranslation> {
    Box::new(NameTranslation)
}

pub(super) struct NameTranslation;
impl SyncTranslation for NameTranslation {
    fn table_name(&self) -> &str {
        "name"
    }

    fn pull_dependencies(&self) -> Vec<&str> {
        vec![CurrencyTranslation.table_name()]
    }

    fn change_log_type(&self) -> Option<ChangelogTableName> {
        Some(ChangelogTableName::Name)
    }

    fn should_translate_to_sync_record(
        &self,
        row: &ChangelogRow,
        r#type: &ToSyncRecordTranslationType,
    ) -> bool {
        match r#type {
            // Which name rows central relays to OG is decided per row in
            // `try_translate_to_upsert/delete_sync_record` via
            // `skip_name_relay_to_legacy` (#9430, #12106) — it needs a database
            // connection, which this method doesn't receive.
            ToSyncRecordTranslationType::PushToLegacyCentral => {
                self.change_log_type().as_ref() == Some(&row.table_name)
            }
            // We are also pushing to omsupply central so that it's available for
            // cross site patient details sharing, same for names_store_join
            ToSyncRecordTranslationType::PushToOmSupplyCentral => {
                self.change_log_type().as_ref() == Some(&row.table_name)
            }
            _ => false,
        }
    }

    fn try_translate_from_upsert_sync_record(
        &self,
        connection: &StorageConnection,
        fk_checker: &crate::sync::translations::FkChecker,
        sync_record: &SyncBufferRow,
    ) -> Result<PullTranslateResult, anyhow::Error> {
        let legacy: LegacyNameRow = sync_record.deserialize()?;

        let existing = NameRowRepository::new(connection).find_one_by_id(&legacy.id)?;
        let existing_deleted_datetime = existing.as_ref().and_then(|row| row.deleted_datetime);
        // Preserve any existing `custom_fields` rather than overwriting the whole
        // blob: an OMS write path (patient custom-field edits) can author keys the
        // legacy importer doesn't own, and a v5 re-pull of an unchanged OG record
        // must not wipe them.
        let existing_custom_fields = existing.and_then(|row| row.custom_fields);

        // The OG→OMS legacy import runs on the central server only. On central we
        // refresh the owned keys (custom_1/2/3) from OG and keep the rest; off
        // central we leave `custom_fields` untouched — it arrives via v7 instead.
        let custom_fields = if CentralServerConfig::is_central_server() {
            merge_legacy_custom_fields(
                existing_custom_fields,
                build_legacy_custom_fields(&legacy),
                &LEGACY_NAME_OWNED_KEYS,
            )
        } else {
            existing_custom_fields
        };

        let LegacyNameRow {
            id,
            name,
            code,
            r#type: legacy_type,
            is_customer,
            is_supplier,
            supplying_store_id,
            first_name,
            last_name,
            female,
            date_of_birth,
            phone,
            charge_code,
            comment,
            country,
            address1,
            address2,
            email,
            website,
            is_manufacturer,
            is_donor,
            on_hold,
            next_of_kin_id,
            next_of_kin_name,
            created_date,
            national_health_number,
            is_deceased,
            created_datetime,
            gender,
            date_of_death,
            custom_data,
            custom_1: _,
            custom_2: _,
            custom_3: _,
            category1_id: _,
            category2_id: _,
            category3_id: _,
            category4_id: _,
            category5_id: _,
            category6_id: _,
            hsh_code,
            hsh_name,
            hsh_id,
            margin,
            freight_factor,
            currency_id,
            is_deleted,
        } = legacy;

        // A non-patient name follows legacy mSupply's flag, keeping the first time it was
        // received. Legacy mSupply marks one deleted only when it merges it into another name,
        // and saves that without sending a merge message to a server set up later. So the flag
        // is how that server learns a supplier, customer or facility was merged away. Only
        // legacy mSupply sends non-patient names, so its `false` clears the deletion too.
        //
        // A patient's deletion stays unless legacy mSupply clears it: a remote may push a
        // patient edit via v6 before it pulls the deletion, so the remote's
        // `is_deleted: false` doesn't override central's `deleted_datetime`
        let deleted_datetime = if legacy_type != LegacyNameRowType::Patient {
            is_deleted.then(|| existing_deleted_datetime.unwrap_or_else(|| Utc::now().naive_utc()))
        } else if is_deleted {
            existing_deleted_datetime.or_else(|| Some(Utc::now().naive_utc()))
        } else if is_from_legacy_central(connection, sync_record)? {
            None
        } else {
            existing_deleted_datetime
        };

        // Custom data for facility or name only (for others, say patient, don't need to have extra overhead or push translation back to json)
        let r#type = legacy_type.to_name_type();
        let custom_data_string = r#type
            .is_facility_or_store()
            .then(|| custom_data.as_ref().map(serde_json::to_string))
            .flatten()
            .transpose()
            .context("Error serialising custom data to string")?;

        // No DB-level FK constraint on supplying_store_id, because the store records also rely on name.
        // We don't want to blank out supplying_store_id if the store record just hasn't been synced yet

        let fk_check = fk_checker.with_table(connection, "name", &id);

        let currency_id = fk_check(currency_id, "currency_id", FkField::Currency)?;

        let result = NameRow {
            id,
            name,
            r#type,
            code,
            is_customer,
            is_supplier,
            supplying_store_id,
            first_name,
            last_name,
            date_of_birth,
            phone,
            charge_code,
            comment,
            country,
            address1,
            address2,
            email,
            website,
            is_manufacturer,
            is_donor,
            on_hold,
            next_of_kin_id,
            next_of_kin_name,
            is_deceased,
            national_health_number,
            gender: gender.or(if legacy_type == LegacyNameRowType::Patient {
                if female {
                    Some(GenderType::Female)
                } else {
                    Some(GenderType::Male)
                }
            } else {
                None
            }),
            created_datetime: created_datetime
                .or(created_date.map(|date| date.and_hms_opt(0, 0, 0).unwrap())),
            date_of_death,
            custom_data_string,
            hsh_code,
            hsh_name,
            hsh_id,
            margin,
            freight_factor,
            currency_id,
            deleted_datetime,
            custom_fields,
        };

        Ok(PullTranslateResult::upsert(result))
    }

    fn try_translate_from_delete_sync_record(
        &self,
        _: &StorageConnection,
        sync_record: &SyncBufferRow,
    ) -> Result<PullTranslateResult, anyhow::Error> {
        Ok(PullTranslateResult::delete(NameRowDelete(
            sync_record.record_id.clone(),
        )))
    }

    fn try_translate_to_upsert_sync_record(
        &self,
        connection: &StorageConnection,
        changelog: &ChangelogRow,
        row: Row,
    ) -> Result<PushTranslateResult, anyhow::Error> {
        if skip_name_relay_to_legacy(connection, changelog)? {
            return Ok(PushTranslateResult::Ignored(
                "Source site pushes name records to legacy itself".to_string(),
            ));
        }

        let Row::Name(name_row) = row else {
            return Ok(PushTranslateResult::NotMatched);
        };
        let NameRow {
            id,
            name,
            code,
            r#type,
            is_customer,
            is_supplier,
            supplying_store_id,
            first_name,
            last_name,
            gender,
            date_of_birth,
            phone,
            charge_code,
            comment,
            country,
            address1,
            address2,
            email,
            website,
            is_manufacturer,
            is_donor,
            on_hold,
            next_of_kin_id,
            next_of_kin_name,
            created_datetime,
            is_deceased,
            date_of_death,
            national_health_number,
            deleted_datetime,
            hsh_code,
            hsh_name,
            hsh_id,
            margin,
            freight_factor,
            currency_id,
            // See comment in pull translation
            custom_data_string: _,
            custom_fields,
        } = name_row;

        let patient_type = match r#type {
            NameRowType::Patient => LegacyNameRowType::Patient,
            _ => {
                return Ok(PushTranslateResult::Ignored(
                    "Only push name records that belong to patients".to_string(),
                ));
            }
        };

        let legacy_row = LegacyNameRow {
            id,
            name,
            code,
            r#type: patient_type,
            is_customer,
            is_supplier,
            supplying_store_id,
            first_name,
            last_name,
            female: gender
                .clone()
                .map(|g| g == GenderType::Female)
                .unwrap_or(false),
            date_of_birth,
            phone,
            charge_code,
            comment,
            country,
            address1,
            address2,
            email,
            website,
            is_manufacturer,
            is_donor,
            on_hold,
            next_of_kin_id,
            next_of_kin_name,
            created_date: created_datetime.map(|datetime| datetime.date()),
            national_health_number,
            is_deceased,
            created_datetime,
            gender,
            date_of_death,
            hsh_code,
            hsh_name,
            hsh_id,
            margin,
            freight_factor,
            currency_id,
            custom_data: None,
            // Reverse of `build_legacy_custom_fields`: carry the patient's
            // `custom_fields` custom fields back into the legacy custom1/2/3 wire
            // columns. Which rows actually ship to OG is decided per row by
            // `skip_name_relay_to_legacy` above (#9430, #12106): rows authored on
            // this server or on a V7 site are pushed, rows from V5/V6 sites are not.
            custom_1: legacy_value_from_custom_fields(&custom_fields, keys::NAME_CUSTOM_1),
            custom_2: legacy_value_from_custom_fields(&custom_fields, keys::NAME_CUSTOM_2),
            custom_3: legacy_value_from_custom_fields(&custom_fields, keys::NAME_CUSTOM_3),
            // Same reverse-mapping for the category dimensions: the stored
            // option id is the leaf `categoryN_ID`. Carried back under the same
            // per-row routing as the custom fields.
            category1_id: legacy_value_from_custom_fields(&custom_fields, keys::NAME_CATEGORY_1),
            category2_id: legacy_value_from_custom_fields(&custom_fields, keys::NAME_CATEGORY_2),
            category3_id: legacy_value_from_custom_fields(&custom_fields, keys::NAME_CATEGORY_3),
            category4_id: legacy_value_from_custom_fields(&custom_fields, keys::NAME_CATEGORY_4),
            category5_id: legacy_value_from_custom_fields(&custom_fields, keys::NAME_CATEGORY_5),
            category6_id: legacy_value_from_custom_fields(&custom_fields, keys::NAME_CATEGORY_6),
            is_deleted: deleted_datetime.is_some(),
        };

        Ok(PushTranslateResult::upsert(
            changelog,
            self.table_name(),
            serde_json::to_value(legacy_row)?,
        ))
    }

    // TODO soft delete
    fn try_translate_to_delete_sync_record(
        &self,
        connection: &StorageConnection,
        changelog: &ChangelogRow,
    ) -> Result<PushTranslateResult, anyhow::Error> {
        if skip_name_relay_to_legacy(connection, changelog)? {
            return Ok(PushTranslateResult::Ignored(
                "Source site pushes name records to legacy itself".to_string(),
            ));
        }

        Ok(PushTranslateResult::delete(changelog, self.table_name()))
    }
}

/// Whether the record was pulled from OG (legacy central), the only sender whose
/// `is_deleted: false` clears a deletion
fn is_from_legacy_central(
    connection: &StorageConnection,
    sync_record: &SyncBufferRow,
) -> Result<bool, anyhow::Error> {
    let legacy_central_site_id = KeyValueStoreRepository::new(connection)
        .get_i32(KeyType::SettingsSyncCentralServerSiteId)?;
    Ok(legacy_central_site_id == Some(sync_record.source_site_id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use repository::{
        CurrencyRow, SyncAction, SyncRecordData,
        mock::{MockData, MockDataInserts},
        system_log_row::{SystemLogRowRepository, SystemLogType},
        test_db::{setup_all, setup_all_with_data},
    };
    use serde_json::json;

    fn legacy_row_with_customs(
        custom_1: Option<&str>,
        custom_2: Option<&str>,
        custom_3: Option<&str>,
    ) -> LegacyNameRow {
        LegacyNameRow {
            id: "id".to_string(),
            name: "n".to_string(),
            code: "c".to_string(),
            r#type: LegacyNameRowType::Patient,
            is_customer: false,
            is_supplier: false,
            supplying_store_id: None,
            first_name: None,
            last_name: None,
            female: false,
            date_of_birth: None,
            phone: None,
            charge_code: None,
            comment: None,
            country: None,
            address1: None,
            address2: None,
            email: None,
            website: None,
            is_manufacturer: false,
            is_donor: false,
            on_hold: false,
            next_of_kin_id: None,
            next_of_kin_name: None,
            created_date: None,
            national_health_number: None,
            is_deceased: false,
            created_datetime: None,
            gender: None,
            date_of_death: None,
            custom_data: None,
            custom_1: custom_1.map(String::from),
            custom_2: custom_2.map(String::from),
            custom_3: custom_3.map(String::from),
            category1_id: None,
            category2_id: None,
            category3_id: None,
            category4_id: None,
            category5_id: None,
            category6_id: None,
            hsh_code: None,
            hsh_id: None,
            hsh_name: None,
            margin: None,
            freight_factor: None,
            currency_id: None,
            is_deleted: false,
        }
    }

    /// The v6 pull selects name rows, but names reach v5/v6 remotes only from legacy central.
    #[test]
    fn name_is_not_sent_over_v6_pull() {
        let changelog = ChangelogRow {
            table_name: ChangelogTableName::Name,
            ..Default::default()
        };
        let sent_by = crate::sync::translations::all_translators()
            .iter()
            .filter(|translator| {
                translator.should_translate_to_sync_record(
                    &changelog,
                    &ToSyncRecordTranslationType::PullFromOmSupplyCentral,
                )
            })
            .count();
        assert_eq!(sent_by, 0);
    }

    #[test]
    fn build_legacy_custom_fields_none_when_all_absent() {
        let row = legacy_row_with_customs(None, None, None);
        assert_eq!(build_legacy_custom_fields(&row), None);
    }

    #[test]
    fn build_legacy_custom_fields_skips_absent_fields() {
        let row = legacy_row_with_customs(Some("Red"), None, Some("Blue"));
        assert_eq!(
            build_legacy_custom_fields(&row),
            Some(json!({"custom_1": "Red", "custom_3": "Blue"}))
        );
    }

    #[test]
    fn build_legacy_custom_fields_all_three() {
        let row = legacy_row_with_customs(Some("A"), Some("B"), Some("C"));
        assert_eq!(
            build_legacy_custom_fields(&row),
            Some(json!({"custom_1": "A", "custom_2": "B", "custom_3": "C"}))
        );
    }

    #[test]
    fn build_legacy_custom_fields_categories() {
        // Categories are stored as OPTION ids alongside the custom fields; empty
        // / absent dimensions are omitted (untouched rows stay clean).
        let mut row = legacy_row_with_customs(None, None, None);
        row.category1_id = Some("CAT1_LEAF".to_string());
        row.category3_id = Some("CAT3".to_string());
        row.category6_id = Some("".to_string()); // empty → omitted
        assert_eq!(
            build_legacy_custom_fields(&row),
            Some(json!({ "name_category_1": "CAT1_LEAF", "name_category_3": "CAT3" }))
        );
    }

    #[test]
    fn merge_preserves_oms_key_while_refreshing_category() {
        // A category edit on a patient lives under an owned key, so a central
        // re-import refreshes it from OG; a non-owned OMS key is preserved.
        let mut row = legacy_row_with_customs(None, None, None);
        row.category2_id = Some("OG_VALUE".to_string());
        let existing = Some(json!({ "name_category_2": "OMS_EDIT", "patient_note": "keep" }));
        assert_eq!(
            merge_legacy_custom_fields(
                existing,
                build_legacy_custom_fields(&row),
                &LEGACY_NAME_OWNED_KEYS
            ),
            Some(json!({ "name_category_2": "OG_VALUE", "patient_note": "keep" }))
        );
    }

    #[test]
    fn legacy_value_from_custom_fields_extracts_string_values() {
        // Inverse of build_legacy_custom_fields: present string keys map back to the
        // legacy custom columns; absent/non-string keys and a NULL blob → None.
        let custom_fields = Some(json!({ "custom_1": "A", "custom_3": 42, "other": "x" }));
        assert_eq!(
            legacy_value_from_custom_fields(&custom_fields, "custom_1"),
            Some("A".to_string())
        );
        // absent key
        assert_eq!(
            legacy_value_from_custom_fields(&custom_fields, "custom_2"),
            None
        );
        // non-string value is not pushed to a TEXT column
        assert_eq!(
            legacy_value_from_custom_fields(&custom_fields, "custom_3"),
            None
        );
        // NULL blob
        assert_eq!(legacy_value_from_custom_fields(&None, "custom_1"), None);
    }

    #[test]
    fn legacy_custom_fields_only_derived_on_central() {
        use crate::sync::{CentralServerConfig, test_util_set_is_central_server};
        let row = legacy_row_with_customs(Some("Red"), None, Some("Blue"));

        // Replicates the pull translator's branch: off central the existing blob is
        // preserved untouched (no local derivation); on central the owned keys are
        // refreshed from OG and merged into whatever else the blob holds.
        let derive = |existing: Option<serde_json::Value>| {
            if CentralServerConfig::is_central_server() {
                merge_legacy_custom_fields(
                    existing,
                    build_legacy_custom_fields(&row),
                    &LEGACY_NAME_OWNED_KEYS,
                )
            } else {
                existing
            }
        };

        // A V5V6 remote must not derive custom fields locally, even when the legacy
        // custom fields are present on the wire — the existing blob is preserved.
        test_util_set_is_central_server(false);
        assert_eq!(derive(None), None);
        assert_eq!(
            derive(Some(json!({"patient_note": "keep"}))),
            Some(json!({"patient_note": "keep"}))
        );

        // The central server derives the owned keys and merges them with the
        // existing OMS-authored keys (and fans the result out over v7).
        test_util_set_is_central_server(true);
        assert_eq!(
            derive(None),
            Some(json!({"custom_1": "Red", "custom_3": "Blue"}))
        );
        assert_eq!(
            derive(Some(json!({"patient_note": "keep"}))),
            Some(json!({"custom_1": "Red", "custom_3": "Blue", "patient_note": "keep"}))
        );

        // Reset shared state for other tests (cargo test runs in-process).
        test_util_set_is_central_server(false);
    }

    /// #9430/#12106 routing: on central, name rows relay to OG only when authored
    /// on this server or on a V7 site; rows from V5/V6 (or unknown) sites are
    /// ignored. Off central the guard is inert.
    #[actix_rt::test]
    async fn name_relay_to_legacy_routed_by_source_site() {
        use crate::sync::test_util_set_is_central_server;
        use repository::{
            KeyType, KeyValueStoreRepository, SiteRow, SiteRowRepository, SyncVersion,
        };

        let (_, connection, _, _) = setup_all(
            "name_relay_to_legacy_routed_by_source_site",
            MockDataInserts::none(),
        )
        .await;

        let current_site_id = 1;
        let v5v6_site_id = 2;
        let v7_site_id = 3;
        let unknown_site_id = 4;

        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(current_site_id))
            .unwrap();
        let site_repo = SiteRowRepository::new(&connection);
        site_repo
            .upsert(&SiteRow {
                id: v5v6_site_id,
                code: "site2".to_string(),
                name: "V5V6 site".to_string(),
                sync_version: SyncVersion::V5V6,
                ..Default::default()
            })
            .unwrap();
        site_repo
            .upsert(&SiteRow {
                id: v7_site_id,
                code: "site3".to_string(),
                name: "V7 site".to_string(),
                sync_version: SyncVersion::V7,
                ..Default::default()
            })
            .unwrap();

        let translator = NameTranslation {};
        let patient = NameRow {
            id: "patient1".to_string(),
            r#type: NameRowType::Patient,
            ..Default::default()
        };
        let changelog_from = |source_site_id: Option<i32>| ChangelogRow {
            table_name: ChangelogTableName::Name,
            record_id: patient.id.clone(),
            source_site_id,
            ..Default::default()
        };

        test_util_set_is_central_server(true);

        // Central-authored and V7-site rows relay to OG. (A None source can't
        // reach translation on central — the v5 push filter excludes it — but
        // the guard leaves it alone.)
        for source in [Some(current_site_id), Some(v7_site_id), None] {
            let result = translator
                .try_translate_to_upsert_sync_record(
                    &connection,
                    &changelog_from(source),
                    Row::Name(patient.clone()),
                )
                .unwrap();
            assert!(
                matches!(result, PushTranslateResult::PushRecord(_)),
                "source {source:?} should push"
            );
        }

        // V5/V6-site and unknown-site rows are ignored, on both push paths.
        for source in [Some(v5v6_site_id), Some(unknown_site_id)] {
            let result = translator
                .try_translate_to_upsert_sync_record(
                    &connection,
                    &changelog_from(source),
                    Row::Name(patient.clone()),
                )
                .unwrap();
            assert!(
                matches!(result, PushTranslateResult::Ignored(_)),
                "source {source:?} should be ignored"
            );
            let result = translator
                .try_translate_to_delete_sync_record(&connection, &changelog_from(source))
                .unwrap();
            assert!(
                matches!(result, PushTranslateResult::Ignored(_)),
                "delete from source {source:?} should be ignored"
            );
        }

        // Off central the guard is inert: a remote pushes its own edits to OG
        // exactly as before.
        test_util_set_is_central_server(false);
        let result = translator
            .try_translate_to_upsert_sync_record(
                &connection,
                &changelog_from(Some(v5v6_site_id)),
                Row::Name(patient.clone()),
            )
            .unwrap();
        assert!(matches!(result, PushTranslateResult::PushRecord(_)));
    }

    #[actix_rt::test]
    async fn test_name_translation() {
        use crate::sync::test::test_data::name as test_data;
        use crate::sync::test_util_set_is_central_server;
        let translator = NameTranslation {};

        // The custom fields import (name_7 fixture) only derives on central,
        // mirroring where the OG→OMS import actually runs (COMS). Other name
        // fixtures carry no custom fields, so this doesn't affect them.
        test_util_set_is_central_server(true);

        // FK validation: NEW_ZEALAND_DOLLARS currency and store_a need to exist.
        // mock_currencies() doesn't include NEW_ZEALAND_DOLLARS so we add it explicitly.
        let (_, connection, _, _) = setup_all_with_data(
            "test_name_translation",
            MockDataInserts::none().names().stores(),
            MockData {
                currencies: vec![CurrencyRow {
                    id: "NEW_ZEALAND_DOLLARS".to_string(),
                    code: "NZD".to_string(),
                    rate: 1.6,
                    is_home_currency: false,
                    date_updated: None,
                    is_active: true,
                }],
                ..Default::default()
            },
        )
        .await;

        for record in test_data::test_pull_upsert_records() {
            assert!(translator.should_translate_from_sync_record(&record.sync_buffer_row));
            // TODO add match record here
            let translation_result = translator
                .try_translate_from_upsert_sync_record(
                    &connection,
                    &crate::sync::translations::FkChecker::new(),
                    &record.sync_buffer_row,
                )
                .unwrap_or_else(|_| {
                    panic!(
                        "Error translating from upsert sync record {:?}",
                        record.sync_buffer_row.record_id
                    )
                });

            assert_eq!(translation_result, record.translated_record);
        }

        for record in test_data::test_pull_delete_records() {
            assert!(translator.should_translate_from_sync_record(&record.sync_buffer_row));
            let translation_result = translator
                .try_translate_from_delete_sync_record(&connection, &record.sync_buffer_row)
                .unwrap_or_else(|_| {
                    panic!(
                        "Error translating from delete sync record {:?}",
                        record.sync_buffer_row.record_id
                    )
                });

            assert_eq!(translation_result, record.translated_record);
        }
    }

    /// OG's `is_deleted` sets any name's `deleted_datetime`. A patient's deletion
    /// stays unless OG says the patient isn't deleted: `false` from another site
    /// keeps it. A non-patient name, which only OG sends, follows OG's flag
    #[actix_rt::test]
    async fn name_pull_is_deleted() {
        use crate::sync::synchroniser::integrate_and_translate_sync_buffer;
        use chrono::NaiveDate;
        use repository::{
            KeyType, KeyValueStoreRepository, SyncBufferRepository, SyncBufferRowInsert,
        };

        const OG_SITE_ID: i32 = 1;
        const OTHER_SITE_ID: i32 = 2;

        let (_, connection, _, _) =
            setup_all("name_pull_is_deleted", MockDataInserts::none().names()).await;
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncCentralServerSiteId, Some(OG_SITE_ID))
            .unwrap();
        let name_repo = NameRowRepository::new(&connection);

        // Integrates a name record from `source_site_id`, returning the stored
        // deleted_datetime. `supplier` and `customer` are facilities that are only that
        let integrate = |id: &str, r#type: &str, source_site_id: i32, is_deleted: bool| {
            let (r#type, is_customer, is_supplier) = match r#type {
                "supplier" => ("facility", false, true),
                "customer" => ("facility", true, false),
                other => (other, true, false),
            };
            let data = json!({
                "ID": id,
                "name": id,
                "code": id,
                "type": r#type,
                "customer": is_customer,
                "supplier": is_supplier,
                "supplying_store_id": "",
                "first": "",
                "last": "",
                "female": false,
                "date_of_birth": "0000-00-00",
                "phone": "",
                "charge code": "",
                "comment": "",
                "country": "",
                "bill_address1": "",
                "bill_address2": "",
                "email": "",
                "url": "",
                "manufacturer": false,
                "donor": false,
                "hold": false,
                "NEXT_OF_KIN_ID": "",
                "next_of_kin_relative": "",
                "created_date": "0000-00-00",
                "national_health_number": "",
                "isDeceased": false,
                "om_created_datetime": "",
                "om_gender": "",
                "is_deleted": is_deleted
            });
            SyncBufferRepository::new(&connection)
                .insert_many(&[SyncBufferRowInsert {
                    record_id: id.to_string(),
                    table_name: "name".to_string(),
                    action: SyncAction::Upsert,
                    data: SyncRecordData(data),
                    source_site_id,
                    ..Default::default()
                }])
                .unwrap();
            integrate_and_translate_sync_buffer(&connection, None, source_site_id, true).unwrap();
            name_repo
                .find_one_by_id(id)
                .unwrap()
                .unwrap()
                .deleted_datetime
        };

        // Not deleted here: OG's deletion sets it
        assert!(integrate("testId", "patient", OG_SITE_ID, true).is_some());

        // Deleted here
        let deleted_at = NaiveDate::from_ymd_opt(2026, 1, 1)
            .unwrap()
            .and_hms_opt(0, 0, 0)
            .unwrap();
        let mut patient = name_repo.find_one_by_id("testId").unwrap().unwrap();
        patient.deleted_datetime = Some(deleted_at);
        name_repo.upsert_one(&patient).unwrap();

        // Re-receiving the deletion keeps the original time
        assert_eq!(
            integrate("testId", "patient", OG_SITE_ID, true),
            Some(deleted_at)
        );
        // `false` from another site keeps it
        assert_eq!(
            integrate("testId", "patient", OTHER_SITE_ID, false),
            Some(deleted_at)
        );
        // `false` from OG clears it
        assert_eq!(integrate("testId", "patient", OG_SITE_ID, false), None);

        // A supplier merged away in OG is deleted, keeping the first time it was
        // received, and comes back if OG says it isn't deleted
        let supplier_deleted_at = integrate("supplier_a", "supplier", OG_SITE_ID, true);
        assert!(supplier_deleted_at.is_some());
        assert_eq!(
            integrate("supplier_a", "supplier", OG_SITE_ID, true),
            supplier_deleted_at
        );
        assert_eq!(integrate("supplier_a", "supplier", OG_SITE_ID, false), None);

        // So is a facility that is only a customer
        let customer_deleted_at = integrate("customer_a", "customer", OG_SITE_ID, true);
        assert!(customer_deleted_at.is_some());
        assert_eq!(
            integrate("customer_a", "customer", OG_SITE_ID, true),
            customer_deleted_at
        );
        assert_eq!(integrate("customer_a", "customer", OG_SITE_ID, false), None);
    }

    /// A name's HSH organisation id is read from OG, and sent back with the name
    #[actix_rt::test]
    async fn name_hsh_id_both_ways() {
        let (_, connection, _, _) =
            setup_all("name_hsh_id_both_ways", MockDataInserts::none()).await;
        let translator = NameTranslation {};

        // The upserted row, as its debug output
        let pulled = |hsh_id: &str| {
            let sync_record = SyncBufferRow {
                table_name: "name".to_string(),
                record_id: "supplier".to_string(),
                data: SyncRecordData(json!({
                    "ID": "supplier",
                    "name": "Supplier",
                    "code": "SUP",
                    "type": "facility",
                    "customer": false,
                    "supplier": true,
                    "supplying_store_id": "",
                    "first": "",
                    "last": "",
                    "female": false,
                    "date_of_birth": "0000-00-00",
                    "phone": "",
                    "charge code": "",
                    "comment": "",
                    "country": "",
                    "bill_address1": "",
                    "bill_address2": "",
                    "email": "",
                    "url": "",
                    "manufacturer": false,
                    "donor": false,
                    "hold": false,
                    "NEXT_OF_KIN_ID": "",
                    "next_of_kin_relative": "",
                    "created_date": "0000-00-00",
                    "national_health_number": "",
                    "isDeceased": false,
                    "om_created_datetime": "",
                    "om_gender": "",
                    "HSH_ID": hsh_id
                })),
                action: SyncAction::Upsert,
                ..Default::default()
            };
            let result = translator
                .try_translate_from_upsert_sync_record(
                    &connection,
                    &crate::sync::translations::FkChecker::new(),
                    &sync_record,
                )
                .unwrap();
            format!("{result:?}")
        };
        assert!(pulled("HSH_ORG_1").contains(r#"hsh_id: Some("HSH_ORG_1")"#));
        // OG sends a blank id for a name not linked to HSH
        assert!(pulled("").contains("hsh_id: None"));

        let patient = NameRow {
            id: "patient".to_string(),
            r#type: NameRowType::Patient,
            hsh_id: Some("HSH_ORG_1".to_string()),
            ..Default::default()
        };
        let PushTranslateResult::PushRecord(pushed) = translator
            .try_translate_to_upsert_sync_record(
                &connection,
                &ChangelogRow {
                    table_name: ChangelogTableName::Name,
                    record_id: patient.id.clone(),
                    ..Default::default()
                },
                Row::Name(patient),
            )
            .unwrap()
        else {
            panic!("expected a push record")
        };
        assert_eq!(pushed[0].record.record_data["HSH_ID"], json!("HSH_ORG_1"));
    }

    /// A deleted patient's record is pushed with `is_deleted: true`
    #[actix_rt::test]
    async fn name_push_deleted_patient() {
        let (_, connection, _, _) =
            setup_all("name_push_deleted_patient", MockDataInserts::none()).await;

        let patient = NameRow {
            id: "patient".to_string(),
            r#type: NameRowType::Patient,
            deleted_datetime: Some(chrono::Utc::now().naive_utc()),
            ..Default::default()
        };
        let PushTranslateResult::PushRecord(pushed) = NameTranslation {}
            .try_translate_to_upsert_sync_record(
                &connection,
                &ChangelogRow {
                    table_name: ChangelogTableName::Name,
                    record_id: patient.id.clone(),
                    ..Default::default()
                },
                Row::Name(patient),
            )
            .unwrap()
        else {
            panic!("expected a push record")
        };
        assert_eq!(pushed[0].record.record_data["is_deleted"], json!(true));
    }

    #[actix_rt::test]
    async fn test_name_clears_invalid_optional_fks_and_writes_system_log() {
        let translator = NameTranslation {};
        let (_, connection, _, _) = setup_all(
            "test_name_clears_invalid_optional_fks_and_writes_system_log",
            MockDataInserts::none(),
        )
        .await;

        let sync_record = SyncBufferRow {
            table_name: "name".to_string(),
            record_id: "NAME_FK_INVALID".to_string(),
            data: SyncRecordData(
                serde_json::from_str(
                    r#"{
                "ID": "NAME_FK_INVALID",
                "name": "Bad FK Name",
                "code": "code",
                "type": "facility",
                "customer": false,
                "supplier": false,
                "supplying_store_id": "does_not_exist_store",
                "first": "",
                "last": "",
                "female": false,
                "date_of_birth": "0000-00-00",
                "phone": "",
                "charge code": "",
                "comment": "",
                "country": "",
                "bill_address1": "",
                "bill_address2": "",
                "email": "",
                "url": "",
                "manufacturer": false,
                "donor": false,
                "hold": false,
                "NEXT_OF_KIN_ID": "",
                "next_of_kin_relative": "",
                "created_date": "0000-00-00",
                "national_health_number": "",
                "isDeceased": false,
                "om_created_datetime": "",
                "om_gender": "",
                "currency_ID": "does_not_exist_currency"
            }"#,
                )
                .unwrap(),
            ),
            action: SyncAction::Upsert,
            ..Default::default()
        };

        let result = translator
            .try_translate_from_upsert_sync_record(
                &connection,
                &crate::sync::translations::FkChecker::new(),
                &sync_record,
            )
            .unwrap();
        let debug = format!("{result:?}");
        // supplying_store_id has no DB-level FK constraint (store depends on name so we can't
        // validate ordering), so it is passed through as-is.
        assert!(
            debug.contains("supplying_store_id: Some(\"does_not_exist_store\")"),
            "{}",
            format!("expected supplying_store_id to pass through unchanged; got:\n{debug}")
        );
        assert!(
            debug.contains("currency_id: None"),
            "{}",
            format!("expected currency_id None; got:\n{debug}")
        );

        let logs = SystemLogRowRepository::new(&connection).find_all().unwrap();
        let fk_errors: Vec<_> = logs
            .iter()
            .filter(|l| l.r#type == SystemLogType::SyncTranslationFkError && l.is_error)
            .collect();
        // Only currency_id is validated (supplying_store_id skipped — no DB FK)
        assert_eq!(fk_errors.len(), 1, "got {fk_errors:?}");
    }
}
