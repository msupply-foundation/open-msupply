//! Test data for tender tests. Seeding a tender at a later status straight through the row
//! repository stands in for the stages that move tenders on.

use chrono::{NaiveDate, Timelike, Utc};
use repository::{
    ActivityLogRow, ActivityLogRowRepository, ActivityLogType, EqualFilter, StorageConnection,
    TenderAdvertisingRoute, TenderDeliveryMethod, TenderExchangeRateRow, TenderLineRow,
    TenderQuoteEvaluationOutcome, TenderQuoteRow, TenderRow, TenderSourcingType, TenderStatus,
    TenderSupplierAddedBy, TenderSupplierRow,
    activity_log::{ActivityLogFilter, ActivityLogRepository},
    mock::{currency_a, mock_store_a, mock_user_account_a},
};
use util::uuid::uuid;

/// A tender in store A, created by user A, at `status`.
pub(crate) fn tender_row(id: &str, number: i64, status: TenderStatus) -> TenderRow {
    // Whole seconds, so a row read back from either database equals the one written.
    let now = Utc::now().naive_utc().with_nanosecond(0).unwrap();
    let reached_confirmed = status != TenderStatus::Planning;
    TenderRow {
        id: id.to_string(),
        store_id: mock_store_a().id,
        tender_number: number,
        status,
        sourcing_type: TenderSourcingType::Competitive,
        advertising_route: Some(TenderAdvertisingRoute::Other),
        created_datetime: now,
        created_by: mock_user_account_a().id,
        confirmed_datetime: reached_confirmed.then_some(now),
        confirmed_by: reached_confirmed.then(|| mock_user_account_a().id),
        finalised_datetime: (status == TenderStatus::Finalised).then_some(now),
        ..Default::default()
    }
}

/// A tender in store A, created by user A, at `status`, with the date and time of every status
/// it has reached: one day apart from Planning on, so their order is the lifecycle's, with the
/// latest status reached now and the earlier ones in the past.
pub(crate) fn tender_at_status(id: &str, number: i64, status: TenderStatus) -> TenderRow {
    use strum::IntoEnumIterator;

    let mut row = tender_row(id, number, status);
    let position = |of: TenderStatus| TenderStatus::iter().position(|s| s == of).unwrap() as i64;
    let created = row.created_datetime - chrono::Duration::days(position(status));
    row.created_datetime = created;
    let reached = |at: TenderStatus| {
        (position(at) <= position(status)).then(|| created + chrono::Duration::days(position(at)))
    };
    row.confirmed_datetime = reached(TenderStatus::Confirmed);
    row.advertised_datetime = reached(TenderStatus::Advertised);
    row.responses_received_datetime = reached(TenderStatus::ResponsesReceived);
    row.evaluation_datetime = reached(TenderStatus::Evaluation);
    row.negotiation_and_award_datetime = reached(TenderStatus::NegotiationAndAward);
    row.finalised_datetime = reached(TenderStatus::Finalised);
    row
}

/// The states a tender line's quantity is saved in (spec/procurement/items/rules.md,
/// "Quantity").
#[derive(Clone, Copy, Debug)]
pub(crate) enum LineQuantity {
    None,
    PackSizeOnly {
        pack_size: f64,
    },
    Packs {
        pack_size: f64,
        number_of_packs: i32,
    },
    TotalOnly {
        total_quantity: f64,
    },
}

/// A tender line for `item_id` with its quantity in `quantity`'s state.
pub(crate) fn tender_line_row(
    id: &str,
    tender_id: &str,
    line_number: i64,
    item_id: &str,
    quantity: LineQuantity,
) -> TenderLineRow {
    let (pack_size, number_of_packs, total_quantity) = match quantity {
        LineQuantity::None => (None, None, None),
        LineQuantity::PackSizeOnly { pack_size } => (Some(pack_size), None, None),
        LineQuantity::Packs {
            pack_size,
            number_of_packs,
        } => (
            Some(pack_size),
            Some(number_of_packs),
            Some(pack_size * number_of_packs as f64),
        ),
        LineQuantity::TotalOnly { total_quantity } => (None, None, Some(total_quantity)),
    };
    TenderLineRow {
        id: id.to_string(),
        tender_id: tender_id.to_string(),
        line_number,
        item_id: item_id.to_string(),
        pack_size,
        number_of_packs,
        total_quantity,
        ..Default::default()
    }
}

/// A supplier invited to the tender, added by `added_by`, with the invitation sent on
/// `date_sent` if given.
pub(crate) fn tender_supplier_row(
    id: &str,
    tender_id: &str,
    name_id: &str,
    added_by: TenderSupplierAddedBy,
    date_sent: Option<NaiveDate>,
) -> TenderSupplierRow {
    TenderSupplierRow {
        id: id.to_string(),
        tender_id: tender_id.to_string(),
        supplier_name_id: name_id.to_string(),
        added_by,
        date_sent,
        ..Default::default()
    }
}

/// A quote for the line from the invited supplier with every offer column filled, in currency
/// A (the home currency), not yet evaluated.
pub(crate) fn tender_quote_row(
    id: &str,
    tender_supplier_id: &str,
    tender_line_id: &str,
) -> TenderQuoteRow {
    TenderQuoteRow {
        id: id.to_string(),
        tender_supplier_id: tender_supplier_id.to_string(),
        tender_line_id: tender_line_id.to_string(),
        evaluation_outcome: TenderQuoteEvaluationOutcome::NotEvaluated,
        is_preferred: false,
        rank: None,
        change_reason: None,
        supplier_reference: Some(format!("{id}_reference")),
        offered_number_of_packs: 10.0,
        offered_pack_size: 20.0,
        price_per_pack: 4.5,
        currency_id: currency_a().id,
        shelf_life: "24 months".to_string(),
        manufacturer: "Manufacturer".to_string(),
        brand_name: Some("Brand".to_string()),
        country_of_origin: Some("New Zealand".to_string()),
        manufacturer_lead_time_weeks: 4,
        delivery_time_weeks: 2,
        delivery_method: Some(TenderDeliveryMethod::Sea),
        lead_time_comment: Some("Lead time comment".to_string()),
        supplier_comment: Some("Supplier comment".to_string()),
        price_adjustment_percent: 0.0,
        evaluator_comment: None,
        hsh_quote_line_id: None,
    }
}

/// The rate the tender converts `currency_id` at.
pub(crate) fn tender_exchange_rate_row(
    id: &str,
    tender_id: &str,
    currency_id: &str,
    rate: f64,
    rate_date: NaiveDate,
) -> TenderExchangeRateRow {
    TenderExchangeRateRow {
        id: id.to_string(),
        tender_id: tender_id.to_string(),
        currency_id: currency_id.to_string(),
        rate,
        rate_date,
    }
}

/// Records that the tender was confirmed, as confirming does.
pub(crate) fn log_confirmed(connection: &StorageConnection, tender_id: &str) {
    ActivityLogRowRepository::new(connection)
        .insert_one(&ActivityLogRow {
            id: uuid(),
            r#type: ActivityLogType::TenderConfirmed,
            user_id: Some(mock_user_account_a().id),
            store_id: Some(mock_store_a().id),
            record_id: Some(tender_id.to_string()),
            datetime: Utc::now().naive_utc(),
            changed_to: None,
            changed_from: None,
        })
        .unwrap();
}

/// The tender's log entries of one type, oldest first.
pub(crate) fn tender_logs(
    connection: &StorageConnection,
    tender_id: &str,
    log_type: ActivityLogType,
) -> Vec<ActivityLogRow> {
    let mut rows: Vec<ActivityLogRow> = ActivityLogRepository::new(connection)
        .query_by_filter(
            ActivityLogFilter::new()
                .record_id(EqualFilter::equal_to(tender_id.to_string()))
                .r#type(log_type.equal_to()),
        )
        .unwrap()
        .into_iter()
        .map(|log| log.activity_log_row)
        .collect();
    rows.sort_by_key(|row| row.datetime);
    rows
}

pub(crate) const CATEGORY_KEY: &str = "tender_category";
pub(crate) const CATEGORY_MEDICINES: &str = "tender_category_medicines";
pub(crate) const CATEGORY_EQUIPMENT: &str = "tender_category_equipment";
pub(crate) const CATEGORY_REMOVED: &str = "tender_category_removed";

/// The tender category field with two options and a removed one, as the central server seeds
/// it and sync fills its options from 4D.
pub(crate) fn seed_tender_category(connection: &StorageConnection) {
    use repository::{
        CustomFieldDisplayMode, CustomFieldKind, CustomFieldOptionRow,
        CustomFieldOptionRowRepository, CustomFieldRow, CustomFieldRowRepository,
        CustomFieldScopeRow, CustomFieldScopeRowRepository, CustomFieldValueType,
    };

    CustomFieldRowRepository::new(connection)
        .upsert_one(&CustomFieldRow {
            id: CATEGORY_KEY.to_string(),
            key: CATEGORY_KEY.to_string(),
            name: "Category".to_string(),
            value_type: CustomFieldValueType::Option,
            kind: CustomFieldKind::Legacy,
            deleted_datetime: None,
        })
        .unwrap();
    CustomFieldScopeRowRepository::new(connection)
        .upsert_one(&CustomFieldScopeRow {
            id: format!("{CATEGORY_KEY}__tender"),
            custom_field_id: CATEGORY_KEY.to_string(),
            scope: "tender".to_string(),
            display_mode: CustomFieldDisplayMode::Visible,
            ..Default::default()
        })
        .unwrap();
    for (id, deleted_datetime) in [
        (CATEGORY_MEDICINES, None),
        (CATEGORY_EQUIPMENT, None),
        (CATEGORY_REMOVED, Some(Utc::now().naive_utc())),
    ] {
        CustomFieldOptionRowRepository::new(connection)
            .upsert_one(&CustomFieldOptionRow {
                id: id.to_string(),
                custom_field_id: CATEGORY_KEY.to_string(),
                key: id.to_string(),
                name: id.to_string(),
                deleted_datetime,
                ..Default::default()
            })
            .unwrap();
    }
}

/// The ids of the parts [`seed_tender_parts`] gives a tender.
pub(crate) struct SeededParts {
    pub line_ids: Vec<String>,
    pub supplier_id: String,
    pub quote_id: String,
    pub contract_id: String,
    pub exchange_rate_id: String,
    pub document_ids: Vec<String>,
    pub file_reference_ids: Vec<String>,
}

/// Two lines (items A and B), an invited supplier with a quote and a contract record, an
/// exchange rate, an internal document with two versions and a supplier's document.
pub(crate) fn seed_tender_parts(connection: &StorageConnection, tender_id: &str) -> SeededParts {
    use repository::{
        SyncFileReferenceRow, SyncFileReferenceRowRepository, TenderContractRow,
        TenderContractRowRepository, TenderDocumentPurpose, TenderDocumentRow,
        TenderDocumentRowRepository, TenderExchangeRateRowRepository, TenderLineRowRepository,
        TenderQuoteRowRepository, TenderSupplierRowRepository,
        mock::{currency_b, mock_item_a, mock_item_b, mock_name_a},
    };

    let id = |part: &str| format!("{tender_id}_{part}");
    let line_ids = vec![id("line_1"), id("line_2")];
    for (number, (line_id, item_id)) in line_ids
        .iter()
        .zip([mock_item_a().id, mock_item_b().id])
        .enumerate()
    {
        TenderLineRowRepository::new(connection)
            .upsert_one(&tender_line_row(
                line_id,
                tender_id,
                number as i64 + 1,
                &item_id,
                LineQuantity::None,
            ))
            .unwrap();
    }
    TenderSupplierRowRepository::new(connection)
        .upsert_one(&tender_supplier_row(
            &id("supplier"),
            tender_id,
            &mock_name_a().id,
            TenderSupplierAddedBy::User,
            None,
        ))
        .unwrap();
    TenderQuoteRowRepository::new(connection)
        .upsert_one(&tender_quote_row(
            &id("quote"),
            &id("supplier"),
            &line_ids[0],
        ))
        .unwrap();
    TenderContractRowRepository::new(connection)
        .upsert_one(&TenderContractRow {
            id: id("contract"),
            tender_supplier_id: id("supplier"),
        })
        .unwrap();
    TenderExchangeRateRowRepository::new(connection)
        .upsert_one(&tender_exchange_rate_row(
            &id("exchange_rate"),
            tender_id,
            &currency_b().id,
            0.9,
            NaiveDate::from_ymd_opt(2026, 1, 1).unwrap(),
        ))
        .unwrap();

    let documents = [
        (
            id("internal_document"),
            None,
            TenderDocumentPurpose::Internal,
        ),
        (
            id("supplier_document"),
            Some(id("supplier")),
            TenderDocumentPurpose::FromSupplier,
        ),
    ];
    let mut file_reference_ids = Vec::new();
    for (document_id, tender_supplier_id, purpose) in &documents {
        TenderDocumentRowRepository::new(connection)
            .upsert_one(&TenderDocumentRow {
                id: document_id.clone(),
                tender_id: tender_id.to_string(),
                tender_supplier_id: tender_supplier_id.clone(),
                purpose: *purpose,
                ..Default::default()
            })
            .unwrap();
    }
    for (file_id, document_id) in [
        (id("file_1"), &documents[0].0),
        (id("file_2"), &documents[0].0),
        (id("file_3"), &documents[1].0),
    ] {
        SyncFileReferenceRowRepository::new(connection)
            .upsert_one(&SyncFileReferenceRow {
                id: file_id.clone(),
                table_name: "tender_document".to_string(),
                record_id: document_id.clone(),
                file_name: "plan.pdf".to_string(),
                created_datetime: Utc::now().naive_utc(),
                user_id: Some(mock_user_account_a().id),
                ..Default::default()
            })
            .unwrap();
        file_reference_ids.push(file_id);
    }

    SeededParts {
        line_ids,
        supplier_id: id("supplier"),
        quote_id: id("quote"),
        contract_id: id("contract"),
        exchange_rate_id: id("exchange_rate"),
        document_ids: documents.into_iter().map(|(id, _, _)| id).collect(),
        file_reference_ids,
    }
}

#[cfg(test)]
mod test {
    use repository::{
        TenderLineRowRepository, TenderRowRepository, TenderSupplierRowRepository,
        mock::{MockDataInserts, mock_item_a, mock_name_a},
        test_db::setup_all,
    };
    use strum::IntoEnumIterator;

    use super::*;

    #[actix_rt::test]
    async fn seeds_each_status_and_quantity_state() {
        let (_, connection, _, _) = setup_all(
            "seeds_each_status_and_quantity_state",
            MockDataInserts::all(),
        )
        .await;

        // Each status has the date and time of every status reached, in lifecycle order, and
        // none of a status not reached
        for (number, status) in TenderStatus::iter().enumerate() {
            let row = tender_at_status(&format!("tender_{number}"), number as i64 + 1, status);
            let reached = [
                Some(row.created_datetime),
                row.confirmed_datetime,
                row.advertised_datetime,
                row.responses_received_datetime,
                row.evaluation_datetime,
                row.negotiation_and_award_datetime,
                row.finalised_datetime,
            ];
            let filled: Vec<_> = reached.iter().flatten().collect();
            assert_eq!(filled.len(), number + 1, "{status:?}");
            assert!(reached[..=number].iter().all(Option::is_some), "{status:?}");
            assert!(
                filled.windows(2).all(|pair| pair[0] < pair[1]),
                "{status:?}"
            );
            // The latest status reached is now, never in the future.
            let latest = **filled.last().unwrap();
            let now = Utc::now().naive_utc();
            assert!(latest <= now, "{status:?}");
            assert!(now - latest < chrono::Duration::minutes(1), "{status:?}");
            TenderRowRepository::new(&connection)
                .upsert_one(&row)
                .unwrap();
        }

        let states = [
            (LineQuantity::None, (None, None, None)),
            (
                LineQuantity::PackSizeOnly { pack_size: 10.0 },
                (Some(10.0), None, None),
            ),
            (
                LineQuantity::Packs {
                    pack_size: 0.5,
                    number_of_packs: 3,
                },
                (Some(0.5), Some(3), Some(1.5)),
            ),
            (
                LineQuantity::TotalOnly {
                    total_quantity: 7.0,
                },
                (None, None, Some(7.0)),
            ),
        ];
        for (index, (quantity, expected)) in states.into_iter().enumerate() {
            let id = format!("line_{index}");
            TenderLineRowRepository::new(&connection)
                .upsert_one(&tender_line_row(
                    &id,
                    "tender_0",
                    index as i64 + 1,
                    &mock_item_a().id,
                    quantity,
                ))
                .unwrap();
            let line = TenderLineRowRepository::new(&connection)
                .find_one_by_id(&id)
                .unwrap()
                .unwrap();
            assert_eq!(
                (line.pack_size, line.number_of_packs, line.total_quantity),
                expected,
                "{quantity:?}"
            );
        }

        let date_sent = NaiveDate::from_ymd_opt(2026, 4, 1);
        TenderSupplierRowRepository::new(&connection)
            .upsert_one(&tender_supplier_row(
                "hsh_supplier",
                "tender_0",
                &mock_name_a().id,
                TenderSupplierAddedBy::Hsh,
                date_sent,
            ))
            .unwrap();
        let supplier = TenderSupplierRowRepository::new(&connection)
            .find_one_by_id("hsh_supplier")
            .unwrap()
            .unwrap();
        assert_eq!(supplier.added_by, TenderSupplierAddedBy::Hsh);
        assert_eq!(supplier.date_sent, date_sent);
    }
}
