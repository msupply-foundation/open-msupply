use chrono::Duration;
use repository::{
    TenderLineRowRepository, TenderQuoteRow, TenderQuoteRowRepository, TenderRow,
    TenderRowRepository, TenderSourcingType, TenderStatus, TenderSupplierAddedBy,
    TenderSupplierRow, TenderSupplierRowRepository,
    mock::{mock_item_b, mock_name_a, mock_store_a},
};

use crate::{
    sync::test_util_set_is_central_server,
    tender::test_util::{
        LineQuantity, tender_at_status, tender_line_row, tender_quote_row, tender_supplier_row,
    },
    tender_quote::test_data::*,
};

impl Fixture {
    fn supplier_quotes(&self, supplier_name_id: &str) -> Vec<(i64, i64, String)> {
        self.service_provider
            .tender_quote_service
            .get_supplier_tender_quotes(&self.context(), &mock_store_a().id, supplier_name_id)
            .unwrap()
            .into_iter()
            .map(|listed| {
                (
                    listed.tender.tender_number,
                    listed.quote.line_number,
                    listed.quote.quote.id,
                )
            })
            .collect()
    }
}

/// Another tender of store A with supplier A invited and a quote from it, created `days_ago`.
fn seed_tender(
    fixture: &Fixture,
    id: &str,
    number: i64,
    status: TenderStatus,
    sourcing_type: TenderSourcingType,
    days_ago: i64,
) {
    let row = tender_at_status(id, number, status);
    TenderRowRepository::new(&fixture.connection)
        .upsert_one(&TenderRow {
            sourcing_type,
            created_datetime: row.created_datetime - Duration::days(days_ago),
            ..row
        })
        .unwrap();
    TenderLineRowRepository::new(&fixture.connection)
        .upsert_one(&tender_line_row(
            &format!("{id}_line"),
            id,
            1,
            &mock_item_b().id,
            LineQuantity::None,
        ))
        .unwrap();
    TenderSupplierRowRepository::new(&fixture.connection)
        .upsert_one(&tender_supplier_row(
            &format!("{id}_supplier"),
            id,
            &mock_name_a().id,
            TenderSupplierAddedBy::User,
            None,
        ))
        .unwrap();
    TenderQuoteRowRepository::new(&fixture.connection)
        .upsert_one(&tender_quote_row(
            &format!("{id}_quote"),
            &format!("{id}_supplier"),
            &format!("{id}_line"),
        ))
        .unwrap();
}

#[actix_rt::test]
async fn the_suppliers_quotes_on_the_stores_tenders() {
    test_util_set_is_central_server(true);
    // Tender 1, in Evaluation, has supplier A's quotes on both its lines.
    let fixture = setup("tender_quote_supplier_quotes", TenderStatus::Evaluation).await;
    seed_tender(
        &fixture,
        "older_finalised",
        2,
        TenderStatus::Finalised,
        TenderSourcingType::Competitive,
        30,
    );
    seed_tender(
        &fixture,
        "newest_price_list",
        3,
        TenderStatus::ResponsesReceived,
        TenderSourcingType::DirectContracting,
        0,
    );
    // The date responded is shown with each quote.
    let responded = chrono::NaiveDate::from_ymd_opt(2026, 10, 1).unwrap();
    let invitation = TenderSupplierRowRepository::new(&fixture.connection)
        .find_one_by_id_any_store(SUPPLIER_A)
        .unwrap()
        .unwrap();
    TenderSupplierRowRepository::new(&fixture.connection)
        .upsert_one(&TenderSupplierRow {
            date_responded: Some(responded),
            ..invitation
        })
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-11.1
    // covers: OMS-REG-PRCM-SRC-11.2
    // covers: OMS-REG-PRCM-SRC-11.3
    // covers: OMS-REG-PRCM-SRC-11.9
    // covers: OMS-REG-PRCM-SRC-11.10
    // The newest tender first, each tender's quotes in line order. The quote on store B's
    // tender, from the same supplier, isn't listed.
    assert_eq!(
        fixture.supplier_quotes(&mock_name_a().id),
        vec![
            (3, 1, "newest_price_list_quote".to_string()),
            (1, 1, QUOTE_1A.to_string()),
            (1, 2, QUOTE_2A.to_string()),
            (2, 1, "older_finalised_quote".to_string()),
        ]
    );

    let listed = fixture
        .service_provider
        .tender_quote_service
        .get_supplier_tender_quotes(&fixture.context(), &mock_store_a().id, &mock_name_a().id)
        .unwrap();
    let quote_1a = listed
        .iter()
        .find(|listed| listed.quote.quote.id == QUOTE_1A)
        .unwrap();
    assert_eq!(quote_1a.tender.id, TENDER);
    assert_eq!(quote_1a.tender.status, TenderStatus::Evaluation);
    assert_eq!(quote_1a.date_responded, Some(responded));
    assert_eq!(quote_1a.quote.item_code, "item_a_code");
    assert_eq!(quote_1a.quote.currency_code, "USD");
    assert_eq!(
        quote_1a.quote.quote,
        TenderQuoteRow {
            evaluation_outcome: repository::TenderQuoteEvaluationOutcome::Acceptable,
            is_preferred: true,
            rank: Some(1),
            price_per_pack: 4.0,
            ..tender_quote_row(QUOTE_1A, SUPPLIER_A, LINE_1)
        }
    );

    // A supplier with no quotes on the store's tenders has none listed.
    assert!(fixture.supplier_quotes("name_store_a").is_empty());

    // Tenders are run on the central server only.
    test_util_set_is_central_server(false);
    assert!(fixture.supplier_quotes(&mock_name_a().id).is_empty());
}
