use chrono::{Duration, NaiveDateTime, Utc};
use repository::{
    InvoiceLineRow, InvoiceLineType, InvoiceRow, InvoiceStatus, InvoiceType, ItemRow,
    TenderLineRow, TenderLineRowRepository, TenderRowRepository, TenderStatus,
    mock::{
        MockData, MockDataInserts, currency_b, mock_name_a, mock_store_a, mock_store_b,
        mock_user_account_a,
    },
    test_db::setup_all_with_data,
};

use crate::{
    service_provider::ServiceProvider,
    tender::{
        TenderEstimatedCostBasis, TenderEstimatedCostsError, TenderEstimatedCostsInput,
        test_util::tender_row,
    },
};

fn item(id: &str) -> ItemRow {
    ItemRow {
        id: id.to_string(),
        name: id.to_string(),
        code: id.to_string(),
        ..Default::default()
    }
}

fn days_ago(days: i64) -> NaiveDateTime {
    Utc::now().naive_utc() - Duration::days(days)
}

fn inbound(id: &str, status: InvoiceStatus, received: NaiveDateTime) -> InvoiceRow {
    InvoiceRow {
        id: id.to_string(),
        store_id: mock_store_a().id,
        name_id: mock_name_a().id,
        r#type: InvoiceType::InboundShipment,
        status,
        created_datetime: received - Duration::days(1),
        received_datetime: Some(received),
        currency_rate: 1.0,
        ..Default::default()
    }
}

fn stock_in(
    invoice_id: &str,
    item_id: &str,
    pack_size: f64,
    cost: f64,
    packs: f64,
) -> InvoiceLineRow {
    InvoiceLineRow {
        id: format!("{invoice_id}_{item_id}"),
        invoice_id: invoice_id.to_string(),
        item_id: item_id.to_string(),
        item_name: item_id.to_string(),
        item_code: item_id.to_string(),
        r#type: InvoiceLineType::StockIn,
        pack_size,
        cost_price_per_pack: cost,
        number_of_packs: packs,
        ..Default::default()
    }
}

#[actix_rt::test]
async fn tender_estimated_costs_from_purchases() {
    let invoices = vec![
        // Received more than a year ago.
        inbound("old", InvoiceStatus::Verified, days_ago(500)),
        inbound("recent", InvoiceStatus::Received, days_ago(30)),
        inbound("earlier", InvoiceStatus::Verified, days_ago(60)),
        // Newer, but not yet received.
        InvoiceRow {
            received_datetime: None,
            ..inbound("not_received", InvoiceStatus::Delivered, days_ago(1))
        },
        // Newer, but transferred from another store.
        InvoiceRow {
            name_store_id: Some(mock_store_b().id),
            ..inbound("transfer", InvoiceStatus::Received, days_ago(1))
        },
        // Invoiced in another currency; the line's cost is in the store's currency.
        InvoiceRow {
            currency_id: Some(currency_b().id),
            currency_rate: 0.9,
            ..inbound("foreign", InvoiceStatus::Verified, days_ago(10))
        },
    ];
    let invoice_lines = vec![
        stock_in("old", "cost_item_a", 10.0, 50.0, 10.0),
        stock_in("recent", "cost_item_a", 20.0, 200.0, 5.0),
        stock_in("earlier", "cost_item_a", 1.0, 4.0, 50.0),
        stock_in("not_received", "cost_item_a", 1.0, 1000.0, 1.0),
        stock_in("transfer", "cost_item_a", 1.0, 999.0, 1.0),
        InvoiceLineRow {
            foreign_currency_price_before_tax: Some(40.0),
            ..stock_in("foreign", "cost_item_b", 2.0, 18.0, 3.0)
        },
    ];

    let (_, connection, connection_manager, _) = setup_all_with_data(
        "tender_estimated_costs_from_purchases",
        MockDataInserts::all(),
        MockData {
            items: vec![
                item("cost_item_a"),
                item("cost_item_b"),
                item("cost_item_none"),
            ],
            invoices,
            invoice_lines,
            ..Default::default()
        },
    )
    .await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = service_provider.tender_service;

    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("tender", 1, TenderStatus::Planning))
        .unwrap();
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("other_tender", 2, TenderStatus::Planning))
        .unwrap();
    let lines = TenderLineRowRepository::new(&connection);
    for (id, tender_id, number, item_id) in [
        ("line_1", "tender", 1, "cost_item_a"),
        ("line_2", "tender", 2, "cost_item_b"),
        ("line_3", "tender", 3, "cost_item_none"),
        ("other_line", "other_tender", 1, "cost_item_a"),
    ] {
        lines
            .upsert_one(&TenderLineRow {
                id: id.to_string(),
                tender_id: tender_id.to_string(),
                line_number: number,
                item_id: item_id.to_string(),
                ..Default::default()
            })
            .unwrap();
    }

    let costs = |basis, months| {
        service
            .tender_estimated_costs(
                &context,
                &mock_store_a().id,
                TenderEstimatedCostsInput {
                    tender_id: "tender".to_string(),
                    basis,
                    months,
                },
            )
            .unwrap()
    };

    // covers: OMS-REG-PRCM-PLN-04.1
    // covers: OMS-REG-PRCM-PLN-04.2
    // covers: OMS-REG-PRCM-PLN-04.3
    // covers: OMS-REG-PRCM-PLN-04.12
    let last = costs(TenderEstimatedCostBasis::LastPurchase, None);
    assert_eq!(
        last.lines
            .iter()
            .map(|line| line.tender_line.id.as_str())
            .collect::<Vec<_>>(),
        ["line_1", "line_2", "line_3"]
    );
    assert_eq!(last.lines[0].price_per_unit, Some(10.0));
    let purchase = last.lines[0].last_purchase.clone().unwrap();
    assert_eq!(purchase.pack_size, 20.0);
    assert_eq!(purchase.cost_price_per_pack, 200.0);
    // covers: OMS-REG-PRCM-PLN-04.8
    assert_eq!(last.lines[1].price_per_unit, Some(9.0));
    // covers: OMS-REG-PRCM-PLN-04.10
    // covers: OMS-REG-PRCM-PLN-04.11
    assert_eq!(last.lines[2].price_per_unit, None);
    assert_eq!(last.lines_without_price, 1);

    // covers: OMS-REG-PRCM-PLN-04.5
    // covers: OMS-REG-PRCM-PLN-04.6
    // covers: OMS-REG-PRCM-PLN-04.7
    // (200 * 5 + 4 * 50) / (5 * 20 + 50 * 1): the purchase from 500 days ago is outside 12 months.
    let average = costs(TenderEstimatedCostBasis::AveragePrice, None);
    assert_eq!(average.months, 12);
    assert_eq!(average.lines[0].price_per_unit, Some(8.0));
    assert_eq!(average.lines[0].last_purchase, None);
    assert_eq!(average.lines[1].price_per_unit, Some(9.0));
    assert_eq!(average.lines_without_price, 1);

    // Over 24 months it is included: (1000 + 200 + 500) / (100 + 50 + 100).
    let longer = costs(TenderEstimatedCostBasis::AveragePrice, Some(24));
    assert_eq!(longer.lines[0].price_per_unit, Some(6.8));

    // A period of no months is rejected.
    assert_eq!(
        service.tender_estimated_costs(
            &context,
            &mock_store_a().id,
            TenderEstimatedCostsInput {
                tender_id: "tender".to_string(),
                basis: TenderEstimatedCostBasis::AveragePrice,
                months: Some(0),
            },
        ),
        Err(TenderEstimatedCostsError::InvalidMonths)
    );
    assert_eq!(
        service.tender_estimated_costs(
            &context,
            &mock_store_b().id,
            TenderEstimatedCostsInput {
                tender_id: "tender".to_string(),
                basis: TenderEstimatedCostBasis::LastPurchase,
                months: None,
            },
        ),
        Err(TenderEstimatedCostsError::NotThisStoreTender)
    );
}
