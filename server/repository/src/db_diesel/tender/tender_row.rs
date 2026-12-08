use crate::{
    RepositoryError, StorageConnection,
    db_diesel::{custom_fields_json::JsonValue, store_row::store},
    diesel_macros::diesel_string_enum,
};
use chrono::{NaiveDate, NaiveDateTime};
use diesel::prelude::*;

// The tender tables never sync, so their enums have no fallback variant: an unknown value is an
// error, as it can only come from this server.
diesel_string_enum! {
    #[derive(Clone, Copy, Eq, Hash, strum::EnumIter)]
    #[strum(serialize_all = "SCREAMING_SNAKE_CASE")]
    pub enum TenderStatus {
        #[default]
        Planning,
        Confirmed,
        Advertised,
        ResponsesReceived,
        Evaluation,
        NegotiationAndAward,
        Finalised,
    }
}

diesel_string_enum! {
    #[derive(Clone, Copy, Eq, Hash, strum::EnumIter)]
    #[strum(serialize_all = "SCREAMING_SNAKE_CASE")]
    pub enum TenderSourcingType {
        #[default]
        Competitive,
        DirectContracting,
    }
}

diesel_string_enum! {
    #[derive(Clone, Copy, Eq, Hash, strum::EnumIter)]
    #[strum(serialize_all = "SCREAMING_SNAKE_CASE")]
    pub enum TenderAdvertisingRoute {
        Hsh,
        #[default]
        Other,
    }
}

diesel_string_enum! {
    #[derive(Clone, Copy, Eq, Hash, strum::EnumIter)]
    #[strum(serialize_all = "SCREAMING_SNAKE_CASE")]
    pub enum TenderMethod {
        #[default]
        Rfq,
        Rft,
    }
}

diesel_string_enum! {
    #[derive(Clone, Copy, Eq, Hash, strum::EnumIter)]
    #[strum(serialize_all = "SCREAMING_SNAKE_CASE")]
    pub enum TenderTerm {
        #[default]
        OneOff,
        ContractPeriod,
        ContractEndDate,
        /// The tender has no term, chosen as such. A tender whose term is empty hasn't had one
        /// chosen yet.
        NoTerm,
    }
}

diesel_string_enum! {
    #[derive(Clone, Copy, Eq, Hash, strum::EnumIter)]
    #[strum(serialize_all = "SCREAMING_SNAKE_CASE")]
    pub enum TenderWorkflow {
        #[default]
        Standard,
        Governance,
    }
}

diesel_string_enum! {
    /// The Incoterms 2020 codes.
    #[derive(Clone, Copy, Eq, Hash, strum::EnumIter)]
    #[strum(serialize_all = "SCREAMING_SNAKE_CASE")]
    pub enum Incoterm {
        #[default]
        Exw,
        Fca,
        Cpt,
        Cip,
        Dap,
        Dpu,
        Ddp,
        Fas,
        Fob,
        Cfr,
        Cif,
    }
}

diesel_string_enum! {
    #[derive(Clone, Copy, Eq, Hash, strum::EnumIter)]
    #[strum(serialize_all = "SCREAMING_SNAKE_CASE")]
    pub enum TenderFinaliseReason {
        #[default]
        DidNotProgress,
        Withdrawn,
        NoQuotesReceived,
        NoAcceptableQuotesReceived,
        NoFurtherOrdersToBeMade,
        SupplyTermEnded,
        /// Explained in `finalise_comment`.
        Other,
    }
}

table! {
    tender (id) {
        id -> Text,
        store_id -> Text,
        tender_number -> BigInt,
        status -> Text,
        sourcing_type -> Text,
        advertising_route -> Nullable<Text>,
        description -> Nullable<Text>,
        method -> Nullable<Text>,
        term -> Nullable<Text>,
        contract_period_years -> Nullable<Integer>,
        contract_period_months -> Nullable<Integer>,
        contract_period_days -> Nullable<Integer>,
        contract_end_date -> Nullable<Date>,
        incoterm -> Nullable<Text>,
        notes -> Nullable<Text>,
        reference -> Nullable<Text>,
        response_deadline_datetime -> Nullable<Timestamp>,
        planned_advertisement_datetime -> Nullable<Timestamp>,
        workflow -> Text,
        custom_fields -> Nullable<crate::db_diesel::custom_fields_json::CustomFieldsJson>,
        created_datetime -> Timestamp,
        created_by -> Text,
        confirmed_datetime -> Nullable<Timestamp>,
        confirmed_by -> Nullable<Text>,
        finalise_reason -> Nullable<Text>,
        finalise_comment -> Nullable<Text>,
        advertised_datetime -> Nullable<Timestamp>,
        responses_received_datetime -> Nullable<Timestamp>,
        evaluation_datetime -> Nullable<Timestamp>,
        negotiation_and_award_datetime -> Nullable<Timestamp>,
        finalised_datetime -> Nullable<Timestamp>,
        exchange_rates_confirmed_datetime -> Nullable<Timestamp>,
        hsh_uploaded_datetime -> Nullable<Timestamp>,
        hsh_uploaded_by -> Nullable<Text>,
        hsh_upload_started_datetime -> Nullable<Timestamp>,
        hsh_download_not_loaded -> Nullable<Text>,
    }
}

joinable!(tender -> store (store_id));

#[derive(Clone, Queryable, Insertable, AsChangeset, Debug, PartialEq, Default)]
#[diesel(treat_none_as_null = true)]
#[diesel(table_name = tender)]
pub struct TenderRow {
    pub id: String,
    pub store_id: String,
    pub tender_number: i64,
    pub status: TenderStatus,
    pub sourcing_type: TenderSourcingType,
    /// How the tender reaches suppliers. Blank until it is chosen: a competitive tender on a
    /// central server connected to HSH starts without one.
    pub advertising_route: Option<TenderAdvertisingRoute>,
    pub description: Option<String>,
    /// Blank for direct contracting, and for a competitive tender until a method is chosen.
    pub method: Option<TenderMethod>,
    pub term: Option<TenderTerm>,
    /// The contract period as entered; blank unless the term is a contract period.
    pub contract_period_years: Option<i32>,
    pub contract_period_months: Option<i32>,
    pub contract_period_days: Option<i32>,
    /// Blank unless the term is a contract end date.
    pub contract_end_date: Option<NaiveDate>,
    pub incoterm: Option<Incoterm>,
    pub notes: Option<String>,
    pub reference: Option<String>,
    pub response_deadline_datetime: Option<NaiveDateTime>,
    /// When the tender is meant to reach suppliers (set when planning).
    pub planned_advertisement_datetime: Option<NaiveDateTime>,
    pub workflow: TenderWorkflow,
    /// Custom-field values keyed by field, the category among them.
    pub custom_fields: Option<JsonValue>,
    pub created_datetime: NaiveDateTime,
    pub created_by: String,
    pub confirmed_datetime: Option<NaiveDateTime>,
    pub confirmed_by: Option<String>,
    pub finalise_reason: Option<TenderFinaliseReason>,
    pub finalise_comment: Option<String>,
    /// When the tender reached Advertised.
    pub advertised_datetime: Option<NaiveDateTime>,
    pub responses_received_datetime: Option<NaiveDateTime>,
    pub evaluation_datetime: Option<NaiveDateTime>,
    pub negotiation_and_award_datetime: Option<NaiveDateTime>,
    pub finalised_datetime: Option<NaiveDateTime>,
    /// When the tender's exchange rates were last confirmed; blank until they are.
    pub exchange_rates_confirmed_datetime: Option<NaiveDateTime>,
    /// When the tender's upload to Health Supply Hub completed; blank until every part of it has
    /// been sent. It decides the rules for an uploaded tender.
    pub hsh_uploaded_datetime: Option<NaiveDateTime>,
    pub hsh_uploaded_by: Option<String>,
    /// When the tender's upload to Health Supply Hub started: set before the first part is sent,
    /// and kept, so from then on part of it may be on HSH and the tender is held as it is.
    pub hsh_upload_started_datetime: Option<NaiveDateTime>,
    /// What the latest download from Health Supply Hub couldn't load, or loaded without a
    /// detail, as JSON. Each download replaces it; blank when it found nothing to list, and
    /// before the first download.
    pub hsh_download_not_loaded: Option<String>,
}

impl TenderRow {
    /// Whether any part of the tender may be on Health Supply Hub: an upload has started, or
    /// finished.
    pub fn hsh_upload_started(&self) -> bool {
        self.hsh_upload_started_datetime.is_some() || self.hsh_uploaded_datetime.is_some()
    }
}

pub struct TenderRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderRowRepository { connection }
    }

    pub fn upsert_one(&self, row: &TenderRow) -> Result<(), RepositoryError> {
        diesel::insert_into(tender::table)
            .values(row)
            .on_conflict(tender::id)
            .do_update()
            .set(row)
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    /// The store's tender with this id. `None` when there's no such tender or it's another
    /// store's: a request can't tell those apart.
    pub fn find_one_by_id(
        &self,
        store_id: &str,
        id: &str,
    ) -> Result<Option<TenderRow>, RepositoryError> {
        let result = tender::table
            .filter(tender::id.eq(id))
            .filter(tender::store_id.eq(store_id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    /// Reads any store's row. Request code reads within its store with `find_one_by_id`;
    /// call this directly only from sync, transfer processors, loaders, migrations, or with
    /// a comment saying why.
    pub fn find_one_by_id_any_store(&self, id: &str) -> Result<Option<TenderRow>, RepositoryError> {
        let result = tender::table
            .filter(tender::id.eq(id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    /// Like `find_one_by_id` (the store's tender), but takes a row-level lock (`SELECT ... FOR UPDATE`) on the
    /// tender row for the rest of the current transaction, so writes that read the tender and
    /// its parts before changing them run one after the other under Postgres' default READ
    /// COMMITTED isolation.
    // feature postgres
    #[cfg(feature = "postgres")]
    pub fn find_one_by_id_for_update(
        &self,
        store_id: &str,
        id: &str,
    ) -> Result<Option<TenderRow>, RepositoryError> {
        let result = tender::table
            .filter(tender::id.eq(id))
            .filter(tender::store_id.eq(store_id))
            .for_update()
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    // feature sqlite
    // SQLite allows only a single write transaction at a time (transactions are opened with
    // `BEGIN IMMEDIATE`), so writers are already serialised and no row-level lock is needed.
    #[cfg(not(feature = "postgres"))]
    pub fn find_one_by_id_for_update(
        &self,
        store_id: &str,
        id: &str,
    ) -> Result<Option<TenderRow>, RepositoryError> {
        self.find_one_by_id(store_id, id)
    }

    /// Reads any store's row. Request code reads within its store with `find_one_by_id`;
    /// call this directly only from sync, transfer processors, loaders, migrations, or with
    /// a comment saying why.
    pub fn find_many_by_id_any_store(
        &self,
        ids: &[String],
    ) -> Result<Vec<TenderRow>, RepositoryError> {
        Ok(tender::table
            .filter(tender::id.eq_any(ids))
            .load(self.connection.lock().connection())?)
    }

    pub fn find_max_tender_number(&self, store_id: &str) -> Result<Option<i64>, RepositoryError> {
        let result = tender::table
            .filter(tender::store_id.eq(store_id))
            .select(diesel::dsl::max(tender::tender_number))
            .first(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn delete(&self, id: &str) -> Result<(), RepositoryError> {
        diesel::delete(tender::table)
            .filter(tender::id.eq(id))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }
}
