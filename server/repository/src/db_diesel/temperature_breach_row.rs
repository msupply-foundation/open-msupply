use super::{StorageConnection, location_row::location, sensor_row::sensor, store_row::store};

use crate::{ChangelogRepository, RowActionType};
use crate::{ChangelogSyncType, SourceSiteId, Upsert, repository_error::RepositoryError};

use chrono::NaiveDateTime;
use diesel::prelude::*;
use diesel_derive_enum::DbEnum;
use serde::{Deserialize, Serialize};

table! {
    temperature_breach (id) {
        id -> Text,
        duration_milliseconds -> Integer,
        #[sql_name = "type"] type_ -> crate::db_diesel::temperature_breach_row::TemperatureBreachTypeMapping,
        sensor_id -> Text,
        location_id -> Nullable<Text>,
        store_id -> Text,
        start_datetime -> Timestamp,
        end_datetime -> Nullable<Timestamp>,
        unacknowledged -> Bool,
        threshold_minimum -> Double,
        threshold_maximum -> Double,
        threshold_duration_milliseconds -> Integer,
        comment -> Nullable<Text>,
    }
}

joinable!(temperature_breach -> sensor (sensor_id));
joinable!(temperature_breach -> store (store_id));
joinable!(temperature_breach -> location (location_id));

#[derive(DbEnum, Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[DbValueStyle = "SCREAMING_SNAKE_CASE"]
pub enum TemperatureBreachType {
    ColdConsecutive,
    ColdCumulative,
    #[default]
    HotConsecutive,
    HotCumulative,
    Excursion,
}

#[derive(
    Clone,
    Queryable,
    Insertable,
    AsChangeset,
    Debug,
    PartialEq,
    Default,
    serde::Serialize,
    serde::Deserialize,
)]
#[diesel(treat_none_as_null = true)]
#[diesel(table_name = temperature_breach)]
pub struct TemperatureBreachRow {
    pub id: String,
    pub duration_milliseconds: i32,
    #[diesel(column_name = "type_")]
    pub r#type: TemperatureBreachType,
    pub sensor_id: String,
    pub location_id: Option<String>,
    pub store_id: String,
    pub start_datetime: NaiveDateTime,
    pub end_datetime: Option<NaiveDateTime>,
    pub unacknowledged: bool,
    pub threshold_minimum: f64,
    pub threshold_maximum: f64,
    pub threshold_duration_milliseconds: i32,
    pub comment: Option<String>,
}
pub struct TemperatureBreachRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TemperatureBreachRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TemperatureBreachRowRepository { connection }
    }

    pub fn _upsert_one(&self, row: &TemperatureBreachRow) -> Result<(), RepositoryError> {
        diesel::insert_into(temperature_breach::table)
            .values(row)
            .on_conflict(temperature_breach::id)
            .do_update()
            .set(row)
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    pub fn upsert_one(&self, row: &TemperatureBreachRow) -> Result<(), RepositoryError> {
        self._upsert_one(row)?;
        let changelog = row.generate_changelog(
            self.connection,
            RowActionType::Upsert,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)
    }

    pub fn update_location_id_by_sensor_id(
        &self,
        sensor_id: &str,
        location_id: &str,
    ) -> Result<(), RepositoryError> {
        let rows_updated = diesel::update(temperature_breach::table)
            .filter(temperature_breach::sensor_id.eq(sensor_id))
            .filter(temperature_breach::location_id.is_null())
            .set(temperature_breach::location_id.eq(Some(location_id)))
            .execute(self.connection.lock().connection())?;

        if rows_updated == 0 {
            return Ok(());
        }

        let breaches = temperature_breach::table
            .filter(temperature_breach::sensor_id.eq(sensor_id))
            .filter(temperature_breach::location_id.eq(location_id))
            .load::<TemperatureBreachRow>(self.connection.lock().connection())?;

        for breach in &breaches {
            let changelog = breach.generate_changelog(
                self.connection,
                RowActionType::Upsert,
                SourceSiteId::CurrentSiteId,
            )?;
            ChangelogRepository::new(self.connection).insert(&changelog)?;
        }

        Ok(())
    }

    /// The store's row with this id. `None` when there's no such row or it's another store's:
    /// a request can't tell those apart.
    pub fn find_one_by_id(
        &self,
        store_id: &str,
        id: &str,
    ) -> Result<Option<TemperatureBreachRow>, RepositoryError> {
        let result = temperature_breach::table
            .filter(temperature_breach::id.eq(id))
            .filter(temperature_breach::store_id.eq(store_id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    /// Reads any store's row. Request code reads within its store with `find_one_by_id`;
    /// call this directly only from sync, transfer processors, loaders, migrations, or with
    /// a comment saying why.
    pub fn find_one_by_id_any_store(
        &self,
        id: &str,
    ) -> Result<Option<TemperatureBreachRow>, RepositoryError> {
        let result = temperature_breach::table
            .filter(temperature_breach::id.eq(id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    pub fn check_exists_by_id(&self, lookup_id: &str) -> Result<bool, RepositoryError> {
        let exists: bool = diesel::select(diesel::dsl::exists(
            temperature_breach::table.filter(temperature_breach::id.eq(lookup_id)),
        ))
        .get_result(self.connection.lock().connection())?;
        Ok(exists)
    }

    /// Reads any store's row. Request code reads within its store with `find_one_by_id`;
    /// call this directly only from sync, transfer processors, loaders, migrations, or with
    /// a comment saying why.
    pub fn find_many_by_id_any_store(
        &self,
        ids: &[String],
    ) -> Result<Vec<TemperatureBreachRow>, RepositoryError> {
        Ok(temperature_breach::table
            .filter(temperature_breach::id.eq_any(ids))
            .load(self.connection.lock().connection())?)
    }
}

impl Upsert for TemperatureBreachRow {
    fn upsert_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        TemperatureBreachRowRepository::new(con)._upsert_one(self)?;

        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => self.generate_changelog(
                con,
                RowActionType::Upsert,
                SourceSiteId::SourceSiteId(source_site_id),
            )?,
            ChangelogSyncType::SyncTypeV7 { changelog_row } => changelog_row,
        };

        ChangelogRepository::new(con).insert(&changelog)?;
        Ok(())
    }

    // Test only
    fn assert_upserted(&self, con: &StorageConnection) {
        assert_eq!(
            TemperatureBreachRowRepository::new(con).find_one_by_id_any_store(&self.id),
            Ok(Some(self.clone()))
        )
    }
}
