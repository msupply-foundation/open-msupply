//! A program setting's order types: the kinds of order its stores can place, such as a normal or
//! an emergency order.
use repository::{
    ProgramRequisitionOrderTypeRow, ProgramRequisitionOrderTypeRowRepository,
    ProgramRequisitionSettingsRowRepository, RepositoryError, StorageConnection, trim_spaces,
};
use util::constants::MISSING_PROGRAM;

/// An order type's numbers, none of which may be below 0.
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum OrderTypeNumber {
    ThresholdMos,
    MaxMos,
    MaxOrderPerPeriod,
    MaxItemsInEmergencyOrder,
}

#[derive(Debug, PartialEq)]
pub enum UpsertOrderTypeError {
    /// The setting is the `MISSING_PROGRAM` placeholder's, which the server needs as it is.
    Protected,
    NameRequired,
    /// Another of the setting's order types has the name, in any letter case.
    DuplicateName {
        other_id: String,
    },
    /// Checked only when the number changes, so a saved order type with one stays editable.
    BelowZero(OrderTypeNumber),
}

/// Adds or updates one order type, which `order_type_errors` has passed.
pub fn upsert_order_type_unchecked(
    connection: &StorageConnection,
    row: &ProgramRequisitionOrderTypeRow,
) -> Result<(), RepositoryError> {
    ProgramRequisitionOrderTypeRowRepository::new(connection).upsert_one(row)
}

pub fn delete_order_type(connection: &StorageConnection, id: &str) -> Result<(), RepositoryError> {
    ProgramRequisitionOrderTypeRowRepository::new(connection).delete(id)
}

/// The same name, spaces around it and letter case not counting, as requisitions match an order
/// type by name in any letter case.
pub fn same_order_type_name(a: &str, b: &str) -> bool {
    trim_spaces(a).to_lowercase() == trim_spaces(b).to_lowercase()
}

/// The setting's order types with the name, as `same_order_type_name` compares them, in id order.
pub fn find_order_types(
    connection: &StorageConnection,
    program_requisition_settings_id: &str,
    name: &str,
) -> Result<Vec<ProgramRequisitionOrderTypeRow>, RepositoryError> {
    let mut order_types: Vec<_> = ProgramRequisitionOrderTypeRowRepository::new(connection)
        .find_many_by_program_requisition_settings_ids(&[
            program_requisition_settings_id.to_string()
        ])?
        .into_iter()
        .filter(|order_type| same_order_type_name(&order_type.name, name))
        .collect();
    order_types.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(order_types)
}

/// Every rule `row` breaks. Only what the save changes is checked. The caller finds its setting.
pub fn order_type_errors(
    connection: &StorageConnection,
    saved: Option<&ProgramRequisitionOrderTypeRow>,
    row: &ProgramRequisitionOrderTypeRow,
) -> Result<Vec<UpsertOrderTypeError>, RepositoryError> {
    let mut errors = Vec::new();
    let settings_change = saved.is_none_or(|saved| {
        saved.program_requisition_settings_id != row.program_requisition_settings_id
    });
    if settings_change
        && ProgramRequisitionSettingsRowRepository::new(connection)
            .find_one_by_id(&row.program_requisition_settings_id)?
            .is_some_and(|settings| settings.program_id == MISSING_PROGRAM)
    {
        errors.push(UpsertOrderTypeError::Protected);
    }
    if row.name.trim().is_empty() {
        errors.push(UpsertOrderTypeError::NameRequired);
    }
    let key_changes =
        settings_change || saved.is_none_or(|saved| !same_order_type_name(&saved.name, &row.name));
    if key_changes
        && let Some(other) =
            find_order_types(connection, &row.program_requisition_settings_id, &row.name)?
                .into_iter()
                .find(|other| other.id != row.id)
    {
        errors.push(UpsertOrderTypeError::DuplicateName { other_id: other.id });
    }
    let numbers = |order_type: &ProgramRequisitionOrderTypeRow| {
        [
            (OrderTypeNumber::ThresholdMos, order_type.threshold_mos),
            (OrderTypeNumber::MaxMos, order_type.max_mos),
            (
                OrderTypeNumber::MaxOrderPerPeriod,
                order_type.max_order_per_period.into(),
            ),
            (
                OrderTypeNumber::MaxItemsInEmergencyOrder,
                order_type.max_items_in_emergency_order.into(),
            ),
        ]
    };
    let saved_numbers = saved.map(numbers);
    for (index, (number, value)) in numbers(row).into_iter().enumerate() {
        let changes = saved_numbers.is_none_or(|saved| saved[index].1 != value);
        if changes && value < 0.0 {
            errors.push(UpsertOrderTypeError::BelowZero(number));
        }
    }
    Ok(errors)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::save_checked;
    use repository::{ProgramRequisitionSettingsRow, mock::MockDataInserts, test_db::setup_all};

    fn save(
        connection: &StorageConnection,
        row: &ProgramRequisitionOrderTypeRow,
    ) -> Result<(), Vec<UpsertOrderTypeError>> {
        let saved = ProgramRequisitionOrderTypeRowRepository::new(connection)
            .find_one_by_id(&row.id)
            .unwrap();
        save_checked(order_type_errors(connection, saved.as_ref(), row), || {
            upsert_order_type_unchecked(connection, row)
        })
    }

    fn order_type(id: &str, settings_id: &str, name: &str) -> ProgramRequisitionOrderTypeRow {
        ProgramRequisitionOrderTypeRow {
            id: id.to_string(),
            program_requisition_settings_id: settings_id.to_string(),
            name: name.to_string(),
            threshold_mos: 2.0,
            max_mos: 4.0,
            max_order_per_period: 1,
            is_emergency: false,
            max_items_in_emergency_order: 0,
        }
    }

    // covers: OMS-REG-CDIO-01.245, .246

    #[actix_rt::test]
    async fn a_settings_order_types_have_their_own_names_and_no_negative_numbers() {
        let (_, connection, _, _) = setup_all("upsert_order_type", MockDataInserts::none()).await;
        crate::program::upsert_settings::insert_program_fixture(&connection);
        let settings = ProgramRequisitionSettingsRowRepository::new(&connection);
        for (id, program_id) in [
            ("malaria_district", "malaria"),
            ("placeholder", MISSING_PROGRAM),
        ] {
            settings
                .upsert_one(&ProgramRequisitionSettingsRow {
                    id: id.to_string(),
                    program_id: program_id.to_string(),
                    name_tag_id: "district".to_string(),
                    period_schedule_id: "monthly".to_string(),
                })
                .unwrap();
        }
        save(
            &connection,
            &order_type("normal", "malaria_district", "Normal"),
        )
        .unwrap();
        // Nor in another letter case, as requisitions match an order type's name in any case.
        for duplicate in [" Normal ", "NORMAL"] {
            assert_eq!(
                save(
                    &connection,
                    &order_type("other", "malaria_district", duplicate)
                ),
                Err(vec![UpsertOrderTypeError::DuplicateName {
                    other_id: "normal".to_string()
                }])
            );
        }
        // An order type can change its own name's letter case.
        save(
            &connection,
            &order_type("normal", "malaria_district", "NORMAL"),
        )
        .unwrap();
        save(
            &connection,
            &order_type("normal", "malaria_district", "Normal"),
        )
        .unwrap();
        assert_eq!(
            save(&connection, &order_type("p", "placeholder", "Normal")),
            Err(vec![UpsertOrderTypeError::Protected])
        );
        assert_eq!(
            save(
                &connection,
                &ProgramRequisitionOrderTypeRow {
                    threshold_mos: -1.0,
                    max_items_in_emergency_order: -3,
                    ..order_type("big", "malaria_district", "Big")
                }
            ),
            Err(vec![
                UpsertOrderTypeError::BelowZero(OrderTypeNumber::ThresholdMos),
                UpsertOrderTypeError::BelowZero(OrderTypeNumber::MaxItemsInEmergencyOrder),
            ])
        );

        // Saved with a negative number: editable while the number stays.
        let negative = ProgramRequisitionOrderTypeRow {
            max_mos: -1.0,
            ..order_type("old", "malaria_district", "Old")
        };
        ProgramRequisitionOrderTypeRowRepository::new(&connection)
            .upsert_one(&negative)
            .unwrap();
        save(
            &connection,
            &ProgramRequisitionOrderTypeRow {
                threshold_mos: 3.0,
                ..negative
            },
        )
        .unwrap();
        delete_order_type(&connection, "old").unwrap();
        assert_eq!(
            find_order_types(&connection, "malaria_district", "Old").unwrap(),
            vec![]
        );
    }
}
