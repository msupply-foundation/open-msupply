//! Test data for tender tests. Seeding a tender at a later status straight through the row
//! repository stands in for the stages that move tenders on.

use chrono::{Timelike, Utc};
use repository::{
    ActivityLogRow, ActivityLogRowRepository, ActivityLogType, EqualFilter, StorageConnection,
    TenderRow, TenderSourcingType, TenderStatus,
    activity_log::{ActivityLogFilter, ActivityLogRepository},
    mock::{mock_store_a, mock_user_account_a},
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
        created_datetime: now,
        created_by: mock_user_account_a().id,
        confirmed_datetime: reached_confirmed.then_some(now),
        confirmed_by: reached_confirmed.then(|| mock_user_account_a().id),
        finalised_datetime: (status == TenderStatus::Finalised).then_some(now),
        ..Default::default()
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
    use chrono::NaiveDate;
    use repository::{
        SyncFileReferenceRow, SyncFileReferenceRowRepository, TenderContractRow,
        TenderContractRowRepository, TenderDocumentPurpose, TenderDocumentRow,
        TenderDocumentRowRepository, TenderExchangeRateRow, TenderExchangeRateRowRepository,
        TenderLineRow, TenderLineRowRepository, TenderQuoteRow, TenderQuoteRowRepository,
        TenderSupplierAddedBy, TenderSupplierRow, TenderSupplierRowRepository,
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
            .upsert_one(&TenderLineRow {
                id: line_id.clone(),
                tender_id: tender_id.to_string(),
                line_number: number as i64 + 1,
                item_id,
                ..Default::default()
            })
            .unwrap();
    }
    TenderSupplierRowRepository::new(connection)
        .upsert_one(&TenderSupplierRow {
            id: id("supplier"),
            tender_id: tender_id.to_string(),
            added_by: TenderSupplierAddedBy::User,
            date_sent: None,
            supplier_name_id: mock_name_a().id,
        })
        .unwrap();
    TenderQuoteRowRepository::new(connection)
        .upsert_one(&TenderQuoteRow {
            id: id("quote"),
            tender_supplier_id: id("supplier"),
            tender_line_id: line_ids[0].clone(),
            ..Default::default()
        })
        .unwrap();
    TenderContractRowRepository::new(connection)
        .upsert_one(&TenderContractRow {
            id: id("contract"),
            tender_supplier_id: id("supplier"),
        })
        .unwrap();
    TenderExchangeRateRowRepository::new(connection)
        .upsert_one(&TenderExchangeRateRow {
            id: id("exchange_rate"),
            tender_id: tender_id.to_string(),
            currency_id: currency_b().id,
            rate: 0.9,
            rate_date: NaiveDate::from_ymd_opt(2026, 1, 1).unwrap(),
        })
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
