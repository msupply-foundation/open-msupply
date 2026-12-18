use repository::{
    RepositoryError, StorageConnection, StorePreferenceRow, StorePreferenceRowRepository,
};

// TODO: migrate to preferences table
// These are existing store preferences from OG. New store prefs should be configured
// through the preferences API
pub fn get_store_preferences(
    connection: &StorageConnection,
    store_id: &str,
) -> Result<StorePreferenceRow, RepositoryError> {
    let store_preferences =
        StorePreferenceRowRepository::new(connection).find_one_by_id_or_default(store_id)?;
    Ok(store_preferences)
}

// Note: If you want to get a new OMS preference, you can access it from the preference directly like this
// let can_manage = ManageVvmStatus.load(connection, store_id);

/// A legacy store preference counted in months.
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum StorePreferenceMonths {
    LeadTime,
    Overstock,
    Understock,
    ItemsExpire,
    StocktakeFrequency,
}

#[derive(Debug, PartialEq)]
pub enum UpsertStorePreferenceError {
    MonthsNegative(StorePreferenceMonths),
    /// The average monthly consumption looks back at least one month.
    LookBackBelowOne,
}

/// Adds or updates one store's preferences, which `store_preference_errors` has passed.
pub fn upsert_store_preference_unchecked(
    connection: &StorageConnection,
    row: &StorePreferenceRow,
) -> Result<(), RepositoryError> {
    StorePreferenceRowRepository::new(connection).upsert_one(row)
}

/// Every rule `row` breaks. Only a value the save changes from `saved` is checked, so a saved
/// value that no longer passes stays editable.
pub fn store_preference_errors(
    saved: &StorePreferenceRow,
    row: &StorePreferenceRow,
) -> Vec<UpsertStorePreferenceError> {
    use StorePreferenceMonths::*;
    let mut errors = Vec::new();
    let months: [(StorePreferenceMonths, fn(&StorePreferenceRow) -> f64); 5] = [
        (LeadTime, |row| row.months_lead_time),
        (Overstock, |row| row.months_overstock),
        (Understock, |row| row.months_understock),
        (ItemsExpire, |row| row.months_items_expire),
        (StocktakeFrequency, |row| row.stocktake_frequency),
    ];
    for (months, value) in months {
        if value(row) < 0.0 && value(row) != value(saved) {
            errors.push(UpsertStorePreferenceError::MonthsNegative(months));
        }
    }
    if row.monthly_consumption_look_back_period < 1.0
        && row.monthly_consumption_look_back_period != saved.monthly_consumption_look_back_period
    {
        errors.push(UpsertStorePreferenceError::LookBackBelowOne);
    }
    errors
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn months_are_not_negative_and_the_look_back_is_a_month_or_more() {
        let saved = StorePreferenceRow::default();
        assert_eq!(store_preference_errors(&saved, &saved), []);
        assert_eq!(
            store_preference_errors(
                &saved,
                &StorePreferenceRow {
                    months_overstock: -1.0,
                    stocktake_frequency: -0.5,
                    monthly_consumption_look_back_period: 0.5,
                    ..saved.clone()
                }
            ),
            [
                UpsertStorePreferenceError::MonthsNegative(StorePreferenceMonths::Overstock),
                UpsertStorePreferenceError::MonthsNegative(
                    StorePreferenceMonths::StocktakeFrequency
                ),
                UpsertStorePreferenceError::LookBackBelowOne,
            ]
        );

        // A saved value that no longer passes stays editable.
        let odd = StorePreferenceRow {
            months_lead_time: -2.0,
            ..saved.clone()
        };
        assert_eq!(
            store_preference_errors(
                &odd,
                &StorePreferenceRow {
                    pack_to_one: true,
                    ..odd.clone()
                }
            ),
            []
        );
    }
}
