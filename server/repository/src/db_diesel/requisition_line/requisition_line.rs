use crate::{
    DBType, ItemRow, Pagination, RequisitionRow, StorageConnection,
    db_diesel::{
        invoice_line_row::invoice_line, invoice_row::invoice, item_row::item,
        stock_on_hand::store_stock_on_hand,
    },
    diesel_extensions::double_coalesce,
    diesel_macros::{
        apply_equal_filter, apply_float_filter, apply_sort, apply_sort_asc_nulls_last,
        apply_sort_no_case, apply_string_filter, apply_string_or_filter,
    },
    repository_error::RepositoryError,
    requisition_row::{RequisitionType, requisition},
};

use diesel::helper_types::sum;
use diesel::{
    dsl::{IntoBoxed, case_when, sum},
    prelude::*,
};

use super::{
    RequisitionLineFilter, RequisitionLineRow, RequisitionLineSort, RequisitionLineSortField,
    requisition_line_row::requisition_line,
};

type RequisitionLineJoin = (RequisitionLineRow, ItemRow, RequisitionRow);

#[derive(Clone, Debug, PartialEq, Default)]
pub struct RequisitionLine {
    pub requisition_line_row: RequisitionLineRow,
    pub item_row: ItemRow,
    pub requisition_row: RequisitionRow,
}

pub struct RequisitionLineRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> RequisitionLineRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        RequisitionLineRepository { connection }
    }

    pub fn count(&self, filter: Option<RequisitionLineFilter>) -> Result<i64, RepositoryError> {
        let query = create_filtered_query(filter)?;
        Ok(query
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    pub fn query_one(
        &self,
        filter: RequisitionLineFilter,
    ) -> Result<Option<RequisitionLine>, RepositoryError> {
        Ok(self.query_by_filter(filter)?.pop())
    }

    pub fn query_by_filter(
        &self,
        filter: RequisitionLineFilter,
    ) -> Result<Vec<RequisitionLine>, RepositoryError> {
        self.query(Pagination::all(), Some(filter), None)
    }

    pub fn query(
        &self,
        pagination: Pagination,
        filter: Option<RequisitionLineFilter>,
        sort: Option<RequisitionLineSort>,
    ) -> Result<Vec<RequisitionLine>, RepositoryError> {
        let mut query = create_filtered_query(filter)?;

        if let Some(sort) = sort {
            match sort.key {
                RequisitionLineSortField::ItemCode => {
                    apply_sort_no_case!(query, sort, item::code);
                }
                RequisitionLineSortField::ItemName => {
                    apply_sort_no_case!(query, sort, item::name);
                }
                RequisitionLineSortField::RequestedQuantity => {
                    apply_sort!(query, sort, requisition_line::requested_quantity);
                }
                RequisitionLineSortField::SuggestedQuantity => {
                    apply_sort!(query, sort, requisition_line::suggested_quantity);
                }
                RequisitionLineSortField::SupplyQuantity => {
                    apply_sort!(query, sort, requisition_line::supply_quantity);
                }
                RequisitionLineSortField::ApprovedQuantity => {
                    apply_sort!(query, sort, requisition_line::approved_quantity);
                }
                RequisitionLineSortField::Comment => {
                    apply_sort_asc_nulls_last!(query, sort, requisition_line::comment);
                }
                RequisitionLineSortField::DefaultPackSize => {
                    apply_sort!(query, sort, item::default_pack_size);
                }
                RequisitionLineSortField::MonthsOfStock => {
                    apply_sort_asc_nulls_last!(query, sort, months_of_stock());
                }
                RequisitionLineSortField::AverageMonthlyConsumption => {
                    apply_sort!(query, sort, requisition_line::average_monthly_consumption);
                }
                RequisitionLineSortField::TargetStock => {
                    apply_sort!(query, sort, target_stock());
                }
                RequisitionLineSortField::AvailableStockOnHand => {
                    apply_sort!(query, sort, requisition_line::available_stock_on_hand);
                }
                RequisitionLineSortField::StockOnHand => {
                    apply_sort!(query, sort, stock_on_hand());
                }
                RequisitionLineSortField::AlreadyIssued => {
                    apply_sort!(query, sort, already_issued());
                }
                RequisitionLineSortField::RemainingQuantityToSupply => {
                    apply_sort!(query, sort, remaining_quantity_to_supply());
                }
            };
        }

        // Stable tiebreaker so paginated results don't shuffle or drop rows
        // when the primary sort column has ties.
        let result = query
            .then_order_by(requisition_line::id.asc())
            .offset(pagination.offset as i64)
            .limit(pagination.limit as i64)
            .load::<RequisitionLineJoin>(self.connection.lock().connection())?;

        Ok(result
            .into_iter()
            .map(
                |(requisition_line_row, item_row, requisition_row)| RequisitionLine {
                    requisition_line_row,
                    item_row,
                    requisition_row,
                },
            )
            .collect())
    }
}

#[diesel::dsl::auto_type]
fn query() -> _ {
    requisition_line::table
        .inner_join(item::table)
        .inner_join(requisition::table)
}

// Stock on hand over the line's monthly demand (its forecast, whatever the
// method: rules › forecasting), as the internal order's months-of-stock column
// shows it. No stock and no demand counts as 0 months; stock but no demand is
// unknown (NULL, so it never matches a filter and sorts last).
#[diesel::dsl::auto_type]
fn months_of_stock() -> _ {
    let zero: f64 = 0.0;
    case_when(
        requisition_line::forecast_monthly_consumption
            .eq(zero)
            .and(requisition_line::available_stock_on_hand.eq(zero)),
        zero.into_sql::<diesel::sql_types::Double>(),
    )
    .when(
        requisition_line::forecast_monthly_consumption.ne(zero),
        requisition_line::available_stock_on_hand / requisition_line::forecast_monthly_consumption,
    )
}

// The stock the line aims for: the requisition's target months of stock times
// the line's monthly demand, as `RequisitionLineNode.targetStock` gives it.
#[diesel::dsl::auto_type]
fn target_stock() -> _ {
    requisition::max_months_of_stock * requisition_line::forecast_monthly_consumption
}

// The units of the line's item already on its requisition's shipments: every
// invoice line, placeholders included, whatever the invoice's status — the
// same sum as `RequisitionLineSupplyStatus::quantity_in_invoices`. A
// correlated subquery rather than a join, so each line stays one row on a page.
#[diesel::dsl::auto_type]
fn already_issued() -> _ {
    let zero: f64 = 0.0;
    double_coalesce::coalesce(
        invoice_line::table
            .inner_join(invoice::table)
            .filter(invoice::requisition_id.eq(requisition_line::requisition_id.nullable()))
            .filter(invoice_line::item_id.eq(requisition_line::item_id))
            .select(sum(invoice_line::pack_size * invoice_line::number_of_packs))
            .single_value(),
        zero,
    )
}

// Supply quantity less what is already issued, clamped at zero — the same
// figure as `RequisitionLineNode.remainingQuantityToSupply`, which is always
// zero on a request requisition (only a response requisition supplies).
#[diesel::dsl::auto_type]
fn remaining_quantity_to_supply() -> _ {
    let zero: f64 = 0.0;
    let request: RequisitionType = RequisitionType::Request;
    case_when(
        requisition::type_.eq(request),
        zero.into_sql::<diesel::sql_types::Double>(),
    )
    .when(
        requisition_line::supply_quantity.gt(already_issued()),
        requisition_line::supply_quantity - already_issued(),
    )
    .otherwise(zero.into_sql::<diesel::sql_types::Double>())
}

// The requisition's store's current total stock of the item, zero when it has
// none — what `itemStats.stockOnHand` shows on a response line.
#[diesel::dsl::auto_type]
fn stock_on_hand() -> _ {
    let zero: f64 = 0.0;
    double_coalesce::coalesce(
        store_stock_on_hand::table
            .filter(store_stock_on_hand::store_id.eq(requisition::store_id))
            .filter(store_stock_on_hand::item_id.eq(requisition_line::item_id))
            .select(store_stock_on_hand::total_stock_on_hand)
            .single_value(),
        zero,
    )
}

type BoxedRequisitionLineQuery = IntoBoxed<'static, query, DBType>;

fn create_filtered_query(
    filter: Option<RequisitionLineFilter>,
) -> Result<BoxedRequisitionLineQuery, RepositoryError> {
    let mut query = query().into_boxed();

    if let Some(f) = filter {
        // or filter needs to be applied before and filters
        if f.item_code_or_name.is_some() {
            apply_string_filter!(query, f.item_code_or_name.clone(), item::code);
            apply_string_or_filter!(query, f.item_code_or_name, item::name);
        }

        apply_equal_filter!(query, f.id, requisition_line::id);
        apply_equal_filter!(query, f.store_id, requisition::store_id);
        apply_equal_filter!(query, f.requisition_id, requisition_line::requisition_id);
        apply_equal_filter!(
            query,
            f.requested_quantity,
            requisition_line::requested_quantity
        );
        apply_equal_filter!(query, f.item_id, item::id);
        apply_equal_filter!(query, f.r#type, requisition::type_);
        apply_equal_filter!(query, f.status, requisition::status);
        apply_string_filter!(query, f.comment, requisition_line::comment);
        apply_float_filter!(query, f.months_of_stock, months_of_stock());
        apply_float_filter!(
            query,
            f.remaining_quantity_to_supply,
            remaining_quantity_to_supply()
        );
    }

    Ok(query)
}

#[cfg(test)]
mod test {
    use crate::{
        EqualFilter, FloatFilter, InvoiceLineRow, InvoiceRow, InvoiceType, Pagination,
        RequisitionLineFilter, RequisitionLineRepository, RequisitionLineRow, RequisitionLineSort,
        RequisitionLineSortField, StockLineRow, StringFilter,
        mock::mock_item_c,
        mock::{
            MockData, MockDataInserts, mock_item_a, mock_item_b, mock_name_a,
            mock_request_draft_requisition, mock_store_a,
        },
        requisition_row::{RequisitionRow, RequisitionType},
        test_db,
    };

    #[actix_rt::test]
    async fn test_requisition_line_filter_and_sort() {
        let requisition = RequisitionRow {
            id: "filter_requisition".to_string(),
            name_id: mock_name_a().id,
            store_id: mock_store_a().id,
            ..Default::default()
        };
        let line_a = RequisitionLineRow {
            id: "filter_line_a".to_string(),
            requisition_id: requisition.id.clone(),
            item_id: mock_item_a().id,
            comment: Some("urgent".to_string()),
            ..Default::default()
        };
        let line_b = RequisitionLineRow {
            id: "filter_line_b".to_string(),
            item_id: mock_item_b().id,
            comment: None,
            ..line_a.clone()
        };
        let other_requisition = RequisitionRow {
            id: "other_requisition".to_string(),
            ..requisition.clone()
        };
        // Same item as line_b, so an item search that leaks past the
        // requisition filter would return it
        let other_line_b = RequisitionLineRow {
            id: "other_line_b".to_string(),
            requisition_id: other_requisition.id.clone(),
            ..line_b.clone()
        };
        let (_, connection, _, _) = test_db::setup_all_with_data(
            "test_requisition_line_filter_and_sort",
            MockDataInserts::none().names().stores().units().items(),
            MockData {
                requisitions: vec![requisition.clone(), other_requisition],
                requisition_lines: vec![line_a.clone(), line_b.clone(), other_line_b],
                ..Default::default()
            },
        )
        .await;
        let repo = RequisitionLineRepository::new(&connection);
        let this_requisition = || {
            RequisitionLineFilter::new()
                .requisition_id(EqualFilter::equal_to(requisition.id.clone()))
        };
        let ids =
            |filter: RequisitionLineFilter, sort: Option<RequisitionLineSort>| -> Vec<String> {
                repo.query(Pagination::all(), Some(filter), sort)
                    .unwrap()
                    .into_iter()
                    .map(|l| l.requisition_line_row.id)
                    .collect()
            };

        // Matches on name as well as code, and still only within the requisition
        let mut by_name = this_requisition();
        by_name.item_code_or_name = Some(StringFilter::like("Item B"));
        assert_eq!(ids(by_name, None), vec![line_b.id.clone()]);

        let mut by_code = this_requisition();
        by_code.item_code_or_name = Some(StringFilter::like("item_a_code"));
        assert_eq!(ids(by_code, None), vec![line_a.id.clone()]);

        assert_eq!(
            ids(this_requisition().comment(StringFilter::like("urg")), None),
            vec![line_a.id.clone()]
        );

        assert_eq!(
            ids(
                this_requisition(),
                Some(RequisitionLineSort {
                    key: RequisitionLineSortField::ItemName,
                    desc: Some(true),
                })
            ),
            vec![line_b.id, line_a.id]
        );
    }

    // Months of stock divides by the line's forecast monthly demand, which is
    // what the internal order's months-of-stock column shows: it differs from
    // AMC on a population or ancillary forecast.
    #[actix_rt::test]
    async fn test_requisition_line_months_of_stock() {
        let line = |id: &str, stock: f64, demand: f64| RequisitionLineRow {
            id: id.to_string(),
            requisition_id: mock_request_draft_requisition().id,
            item_id: mock_item_a().id,
            available_stock_on_hand: stock,
            forecast_monthly_consumption: demand,
            // AMC disagrees with the forecast on every line, so a sort or
            // filter on AMC would give a different answer.
            average_monthly_consumption: demand * 10.0 + 1.0,
            ..Default::default()
        };
        let (_, connection, _, _) = test_db::setup_all_with_data(
            "test_requisition_line_months_of_stock",
            MockDataInserts::all(),
            MockData {
                requisition_lines: vec![
                    line("no_stock_no_consumption", 0.0, 0.0),
                    line("two_months", 20.0, 10.0),
                    line("stock_no_consumption", 5.0, 0.0),
                ],
                ..Default::default()
            },
        )
        .await;
        let repo = RequisitionLineRepository::new(&connection);
        let these_lines = || {
            RequisitionLineFilter::new().id(EqualFilter::equal_any(vec![
                "no_stock_no_consumption".to_string(),
                "two_months".to_string(),
                "stock_no_consumption".to_string(),
            ]))
        };
        let ids = |lines: Vec<crate::RequisitionLine>| -> Vec<String> {
            lines
                .into_iter()
                .map(|l| l.requisition_line_row.id)
                .collect()
        };

        // Unknown months of stock (stock, no consumption) never matches a filter
        let under_one_month = repo
            .query_by_filter(these_lines().months_of_stock(FloatFilter::less_than(1.0)))
            .unwrap();
        assert_eq!(ids(under_one_month), vec!["no_stock_no_consumption"]);

        let sorted = repo
            .query(
                Pagination::all(),
                Some(these_lines()),
                Some(RequisitionLineSort {
                    key: RequisitionLineSortField::MonthsOfStock,
                    desc: None,
                }),
            )
            .unwrap();
        assert_eq!(
            ids(sorted),
            vec![
                "no_stock_no_consumption",
                "two_months",
                "stock_no_consumption"
            ]
        );
    }

    // OMS-REG-REPL-04: the internal order's paged line table sorts its AMC and
    // target stock columns on the server.
    #[actix_rt::test]
    async fn test_requisition_line_amc_and_target_stock_sorts() {
        let requisition = RequisitionRow {
            id: "target_requisition".to_string(),
            name_id: mock_name_a().id,
            store_id: mock_store_a().id,
            r#type: RequisitionType::Request,
            max_months_of_stock: 3.0,
            ..Default::default()
        };
        let line = |id: &str, item_id: String, amc: f64, demand: f64| RequisitionLineRow {
            id: id.to_string(),
            requisition_id: requisition.id.clone(),
            item_id,
            average_monthly_consumption: amc,
            forecast_monthly_consumption: demand,
            ..Default::default()
        };
        // AMC and the forecast put the lines in opposite orders, so each sort
        // has to read its own figure.
        let line_a = line("target_line_a", mock_item_a().id, 30.0, 1.0);
        let line_b = line("target_line_b", mock_item_b().id, 10.0, 5.0);
        let line_c = line("target_line_c", mock_item_c().id, 20.0, 2.0);

        let (_, connection, _, _) = test_db::setup_all_with_data(
            "test_requisition_line_amc_and_target_stock_sorts",
            MockDataInserts::none().names().stores().units().items(),
            MockData {
                requisitions: vec![requisition.clone()],
                requisition_lines: vec![line_a.clone(), line_b.clone(), line_c.clone()],
                ..Default::default()
            },
        )
        .await;
        let repo = RequisitionLineRepository::new(&connection);
        let sorted = |key: RequisitionLineSortField, desc: bool| -> Vec<String> {
            repo.query(
                Pagination::all(),
                Some(
                    RequisitionLineFilter::new()
                        .requisition_id(EqualFilter::equal_to(requisition.id.clone())),
                ),
                Some(RequisitionLineSort {
                    key,
                    desc: Some(desc),
                }),
            )
            .unwrap()
            .into_iter()
            .map(|l| l.requisition_line_row.id)
            .collect()
        };

        // AMC: b 10, c 20, a 30
        assert_eq!(
            sorted(RequisitionLineSortField::AverageMonthlyConsumption, false),
            vec![line_b.id.clone(), line_c.id.clone(), line_a.id.clone()]
        );
        // Target stock (3 months x demand): b 15, c 6, a 3
        assert_eq!(
            sorted(RequisitionLineSortField::TargetStock, true),
            vec![line_b.id.clone(), line_c.id.clone(), line_a.id.clone()]
        );
    }

    // OMS-REG-DIST-06: the paged line table sorts on figures worked out from
    // the requisition's shipments and the store's stock, so the server has to
    // compute them the same way the line's own fields do.
    #[actix_rt::test]
    async fn test_requisition_line_supply_and_stock_sorts() {
        let requisition = RequisitionRow {
            id: "supply_requisition".to_string(),
            name_id: mock_name_a().id,
            store_id: mock_store_a().id,
            r#type: RequisitionType::Response,
            ..Default::default()
        };
        let line =
            |id: &str, item_id: String, supply: f64, customer_stock: f64| RequisitionLineRow {
                id: id.to_string(),
                requisition_id: requisition.id.clone(),
                item_id,
                supply_quantity: supply,
                available_stock_on_hand: customer_stock,
                ..Default::default()
            };
        // a: 10 to supply, 10 issued -> 0 remaining
        // b: 20 to supply, 7 issued over two shipment lines -> 13 remaining
        // c: 5 to supply, 9 issued (over-issued) -> 0 remaining, not negative
        let line_a = line("supply_line_a", mock_item_a().id, 10.0, 3.0);
        let line_b = line("supply_line_b", mock_item_b().id, 20.0, 1.0);
        let line_c = line("supply_line_c", mock_item_c().id, 5.0, 2.0);
        // An internal order (request requisition) supplies nothing, so its
        // line has nothing remaining whatever its supply quantity.
        let request = RequisitionRow {
            id: "supply_request".to_string(),
            r#type: RequisitionType::Request,
            ..requisition.clone()
        };
        let request_line = RequisitionLineRow {
            id: "supply_request_line".to_string(),
            requisition_id: request.id.clone(),
            ..line("", mock_item_a().id, 10.0, 0.0)
        };

        let shipment = InvoiceRow {
            id: "supply_shipment".to_string(),
            name_id: mock_name_a().id,
            store_id: mock_store_a().id,
            r#type: InvoiceType::OutboundShipment,
            requisition_id: Some(requisition.id.clone()),
            ..Default::default()
        };
        // Not linked to the requisition: its item b must not count as issued.
        let other_shipment = InvoiceRow {
            id: "unlinked_shipment".to_string(),
            requisition_id: None,
            ..shipment.clone()
        };
        let shipped =
            |id: &str, invoice: &InvoiceRow, item_id: String, pack_size: f64, packs: f64| {
                InvoiceLineRow {
                    id: id.to_string(),
                    invoice_id: invoice.id.clone(),
                    item_id,
                    pack_size,
                    number_of_packs: packs,
                    ..Default::default()
                }
            };
        let stock = |id: &str, item_id: String, packs: f64| StockLineRow {
            id: id.to_string(),
            item_id,
            store_id: mock_store_a().id,
            pack_size: 1.0,
            available_number_of_packs: packs,
            total_number_of_packs: packs,
            ..Default::default()
        };

        let (_, connection, _, _) = test_db::setup_all_with_data(
            "test_requisition_line_supply_and_stock_sorts",
            MockDataInserts::none().names().stores().units().items(),
            MockData {
                requisitions: vec![requisition.clone(), request.clone()],
                requisition_lines: vec![
                    line_a.clone(),
                    line_b.clone(),
                    line_c.clone(),
                    request_line.clone(),
                ],
                invoices: vec![shipment.clone(), other_shipment.clone()],
                invoice_lines: vec![
                    shipped("issued_a", &shipment, mock_item_a().id, 2.0, 5.0),
                    shipped("issued_b_1", &shipment, mock_item_b().id, 1.0, 3.0),
                    shipped("issued_b_2", &shipment, mock_item_b().id, 2.0, 2.0),
                    shipped("issued_c", &shipment, mock_item_c().id, 9.0, 1.0),
                    shipped("unlinked_b", &other_shipment, mock_item_b().id, 1.0, 100.0),
                ],
                // b has no stock at all, so it sorts as zero
                stock_lines: vec![
                    stock("stock_a", mock_item_a().id, 50.0),
                    stock("stock_c", mock_item_c().id, 8.0),
                ],
                ..Default::default()
            },
        )
        .await;
        let repo = RequisitionLineRepository::new(&connection);
        let this_requisition = || {
            RequisitionLineFilter::new()
                .requisition_id(EqualFilter::equal_to(requisition.id.clone()))
        };
        let sorted = |key: RequisitionLineSortField, desc: bool| -> Vec<String> {
            repo.query(
                Pagination::all(),
                Some(this_requisition()),
                Some(RequisitionLineSort {
                    key,
                    desc: Some(desc),
                }),
            )
            .unwrap()
            .into_iter()
            .map(|l| l.requisition_line_row.id)
            .collect()
        };

        // Issued: b 7, a 10, c 9 -> ascending b, c, a
        assert_eq!(
            sorted(RequisitionLineSortField::AlreadyIssued, false),
            vec![line_b.id.clone(), line_c.id.clone(), line_a.id.clone()]
        );
        // Remaining: b 13, a and c both 0 (ties fall back to line id)
        assert_eq!(
            sorted(RequisitionLineSortField::RemainingQuantityToSupply, true),
            vec![line_b.id.clone(), line_a.id.clone(), line_c.id.clone()]
        );
        // Our stock: a 50, c 8, b none (0)
        assert_eq!(
            sorted(RequisitionLineSortField::StockOnHand, true),
            vec![line_a.id.clone(), line_c.id.clone(), line_b.id.clone()]
        );
        // Their stock: b 1, c 2, a 3
        assert_eq!(
            sorted(RequisitionLineSortField::AvailableStockOnHand, false),
            vec![line_b.id.clone(), line_c.id.clone(), line_a.id.clone()]
        );

        // Only b still has something to supply
        let remaining = repo
            .query_by_filter(
                this_requisition().remaining_quantity_to_supply(FloatFilter::greater_than(0.0)),
            )
            .unwrap();
        assert_eq!(
            remaining
                .into_iter()
                .map(|l| l.requisition_line_row.id)
                .collect::<Vec<_>>(),
            vec![line_b.id]
        );

        // The request line has 10 to supply and nothing issued, but still
        // counts as nothing remaining, as `remainingQuantityToSupply` says.
        let request_remaining = repo
            .query_by_filter(
                RequisitionLineFilter::new()
                    .requisition_id(EqualFilter::equal_to(request.id.clone()))
                    .remaining_quantity_to_supply(FloatFilter::greater_than(0.0)),
            )
            .unwrap();
        assert!(request_remaining.is_empty());
    }
}
