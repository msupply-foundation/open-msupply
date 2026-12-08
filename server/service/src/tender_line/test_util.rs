//! Test setup shared by the tender line operations' tests.

use repository::{
    ActivityLogRow, ActivityLogType, ItemRow, MasterListLineRow, MasterListNameJoinRow,
    MasterListRow, StorageConnection, TenderLineRow, TenderLineRowRepository, TenderRowRepository,
    TenderStatus, UnitRow,
    mock::{
        MockData, MockDataInserts, common::FullMockMasterList, mock_item_a, mock_item_b,
        mock_store_a, mock_user_account_a,
    },
    test_db::setup_all_with_data,
};

use crate::{
    service_provider::{ServiceContext, ServiceProvider},
    tender::test_util::{LineQuantity, tender_line_row, tender_logs, tender_row},
    tender_line::{InsertTenderLineInput, TenderLineQuantityInput},
};

/// An item no master list of store A's name holds, so it isn't visible in store A. Its unit is
/// [`UNIT_NAME`].
pub(crate) const HIDDEN_ITEM: &str = "tender_hidden_item";
pub(crate) const UNIT_NAME: &str = "Tablet";

/// A master list of store A's name holding items A and B, so both are visible in store A.
fn store_a_items() -> FullMockMasterList {
    let list_id = "tender_line_items";
    FullMockMasterList {
        master_list: MasterListRow {
            id: list_id.to_string(),
            name: list_id.to_string(),
            code: list_id.to_string(),
            is_active: true,
            ..Default::default()
        },
        joins: vec![MasterListNameJoinRow {
            id: list_id.to_string(),
            master_list_id: list_id.to_string(),
            name_id: mock_store_a().name_id,
        }],
        lines: [mock_item_a(), mock_item_b()]
            .iter()
            .map(|item| MasterListLineRow {
                id: format!("{list_id}_{}", item.id),
                item_id: item.id.clone(),
                master_list_id: list_id.to_string(),
                ..Default::default()
            })
            .collect(),
    }
}

pub(crate) struct TestSetup {
    pub connection: StorageConnection,
    pub service_provider: ServiceProvider,
    pub context: ServiceContext,
    pub store_id: String,
}

/// A database with the mock data, items A and B visible in store A, the hidden item, and a
/// tender `tender` in store A at `status`.
pub(crate) async fn setup(db_name: &str, status: TenderStatus) -> TestSetup {
    let (_, connection, connection_manager, _) = setup_all_with_data(
        db_name,
        MockDataInserts::all(),
        MockData {
            units: vec![UnitRow {
                id: "tender_unit".to_string(),
                name: UNIT_NAME.to_string(),
                is_active: true,
                ..Default::default()
            }],
            items: vec![ItemRow {
                id: HIDDEN_ITEM.to_string(),
                name: "Hidden item".to_string(),
                code: "hidden".to_string(),
                unit_id: Some("tender_unit".to_string()),
                ..Default::default()
            }],
            full_master_lists: vec![store_a_items()],
            ..Default::default()
        },
    )
    .await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let setup = TestSetup {
        connection,
        service_provider,
        context,
        store_id: mock_store_a().id,
    };
    setup.set_status(status);
    setup
}

impl TestSetup {
    pub(crate) fn set_status(&self, status: TenderStatus) {
        TenderRowRepository::new(&self.connection)
            .upsert_one(&tender_row("tender", 1, status))
            .unwrap();
    }

    /// Writes lines straight to the table, numbered 1 up in the order given.
    pub(crate) fn seed_lines(&self, lines: &[(&str, &str, LineQuantity)]) {
        let repository = TenderLineRowRepository::new(&self.connection);
        for (index, (id, item_id, quantity)) in lines.iter().enumerate() {
            repository
                .upsert_one(&tender_line_row(
                    id,
                    "tender",
                    index as i64 + 1,
                    item_id,
                    *quantity,
                ))
                .unwrap();
        }
    }

    pub(crate) fn line(&self, id: &str) -> Option<TenderLineRow> {
        TenderLineRowRepository::new(&self.connection)
            .find_one_by_id_any_store(id)
            .unwrap()
    }

    /// The tender's line ids in line-number order, with their numbers.
    pub(crate) fn numbers(&self) -> Vec<(String, i64)> {
        crate::tender_line::common::tender_lines(&self.connection, "tender")
            .unwrap()
            .into_iter()
            .map(|line| (line.id, line.line_number))
            .collect()
    }

    pub(crate) fn logs(&self, log_type: ActivityLogType) -> Vec<ActivityLogRow> {
        tender_logs(&self.connection, "tender", log_type)
    }
}

pub(crate) fn json(text: &Option<String>) -> serde_json::Value {
    serde_json::from_str(text.as_deref().unwrap_or("null")).unwrap()
}

/// A line for the item on `tender` with no quantity or notes.
pub(crate) fn new_line(id: &str, item_id: &str) -> InsertTenderLineInput {
    InsertTenderLineInput {
        id: id.to_string(),
        tender_id: "tender".to_string(),
        item_id: item_id.to_string(),
        ..Default::default()
    }
}

pub(crate) fn packs(pack_size: f64, number_of_packs: f64) -> TenderLineQuantityInput {
    TenderLineQuantityInput {
        pack_size: Some(pack_size),
        number_of_packs: Some(number_of_packs),
        total_quantity: None,
    }
}

pub(crate) fn total_only(total_quantity: f64) -> TenderLineQuantityInput {
    TenderLineQuantityInput {
        total_quantity: Some(total_quantity),
        ..Default::default()
    }
}
