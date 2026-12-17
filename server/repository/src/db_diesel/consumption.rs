use super::StorageConnection;
use crate::{
    DBType, DateFilter, EqualFilter, InvoiceType, ItemFilter, ItemRepository, RepositoryError,
    diesel_macros::{apply_date_filter, apply_equal_filter},
    item_row::item,
};
use chrono::NaiveDate;
use diesel::prelude::*;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

table! {
    consumption (id) {
        id -> Text,
        item_id -> Text,
        store_id -> Text,
        quantity -> Double,
        date -> Date,
        invoice_type -> crate::db_diesel::invoice_row::InvoiceTypeMapping,
        name_id -> Text,
        name_properties -> Nullable<Text>,
        is_estimate -> Bool,
    }
}

#[derive(Clone, Queryable, Debug, PartialEq, Default, Serialize, Deserialize)]
pub struct ConsumptionRow {
    pub id: String,
    pub item_id: String,
    pub store_id: String,
    pub quantity: f64,
    pub date: NaiveDate,
    pub invoice_type: InvoiceType,
    pub name_id: String,
    pub name_properties: Option<String>,
    /// From `consumption_estimate` rather than a shipment or prescription
    pub is_estimate: bool,
}

#[derive(Clone, Debug, PartialEq, Default, TS, Serialize, Deserialize)]
pub struct ConsumptionFilter {
    #[ts(optional)]
    pub item_id: Option<EqualFilter<String>>,
    #[ts(optional)]
    pub store_id: Option<EqualFilter<String>>,
    #[ts(optional)]
    pub date: Option<DateFilter>,
    #[ts(optional)]
    pub item: Option<(/* store_id */ String, ItemFilter)>,
}

pub struct ConsumptionRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> ConsumptionRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        ConsumptionRepository { connection }
    }

    pub fn query_one(
        &self,
        filter: ConsumptionFilter,
    ) -> Result<Option<ConsumptionRow>, RepositoryError> {
        Ok(self.query(Some(filter))?.pop())
    }

    pub fn query(
        &self,
        filter: Option<ConsumptionFilter>,
    ) -> Result<Vec<ConsumptionRow>, RepositoryError> {
        // Query Consumption
        let query = create_filtered_query(filter);

        // Debug diesel query
        // log::info!(
        //     "{}",
        //     diesel::debug_query::<crate::DBType, _>(&query).to_string()
        // );

        let result = query.load::<ConsumptionRow>(self.connection.lock().connection())?;

        Ok(result)
    }

    /// Only consumption the store recorded itself, leaving out estimates
    pub fn query_actual(
        &self,
        filter: Option<ConsumptionFilter>,
    ) -> Result<Vec<ConsumptionRow>, RepositoryError> {
        let query = create_filtered_query(filter).filter(consumption::is_estimate.eq(false));

        let result = query.load::<ConsumptionRow>(self.connection.lock().connection())?;

        Ok(result)
    }

    /// Get item ids with consumption > 0
    ///
    /// Rows are signed, so an item counts only if its rows add up to more than zero: one whose
    /// only consumption was cancelled nets to zero and is left out.
    pub fn query_items_with_consumption(
        &self,
        filter: Option<ConsumptionFilter>,
    ) -> Result<Vec<String>, RepositoryError> {
        // Summed here rather than with GROUP BY ... HAVING, which diesel can't add to a boxed query
        let query = create_filtered_query(filter)
            .select((consumption::item_id, consumption::quantity))
            .order(consumption::item_id);

        // Debug diesel query
        // log::info!(
        //     "{}",
        //     diesel::debug_query::<crate::DBType, _>(&query).to_string()
        // );

        let rows = query.load::<(String, f64)>(self.connection.lock().connection())?;

        let mut totals: Vec<(String, f64)> = Vec::new();
        for (item_id, quantity) in rows {
            match totals.last_mut() {
                Some((last_item_id, total)) if *last_item_id == item_id => *total += quantity,
                _ => totals.push((item_id, quantity)),
            }
        }

        Ok(totals
            .into_iter()
            .filter(|(_, total)| *total > 0.0)
            .map(|(item_id, _)| item_id)
            .collect())
    }
}

type BoxedConsumptionQuery = consumption::BoxedQuery<'static, DBType>;

fn create_filtered_query(filter: Option<ConsumptionFilter>) -> BoxedConsumptionQuery {
    let mut query = consumption::table.into_boxed();

    if let Some(f) = filter {
        let ConsumptionFilter {
            item_id,
            date,
            store_id,
            item,
        } = f;

        apply_equal_filter!(query, item_id, consumption::item_id);
        apply_equal_filter!(query, store_id, consumption::store_id);
        apply_date_filter!(query, date, consumption::date);

        if let Some((store_id, item_filter)) = item {
            let item_query = ItemRepository::create_filtered_query(store_id, Some(item_filter));
            query = query.filter(consumption::item_id.eq_any(item_query.select(item::id)));
        }
    }

    query
}

impl ConsumptionFilter {
    pub fn new() -> ConsumptionFilter {
        ConsumptionFilter::default()
    }

    pub fn item_id(mut self, filter: EqualFilter<String>) -> Self {
        self.item_id = Some(filter);
        self
    }

    pub fn store_id(mut self, filter: EqualFilter<String>) -> Self {
        self.store_id = Some(filter);
        self
    }

    pub fn date(mut self, filter: DateFilter) -> Self {
        self.date = Some(filter);
        self
    }

    pub fn item(mut self, filter: (/* store_id */ String, ItemFilter)) -> Self {
        self.item = Some(filter);
        self
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use crate::{
        InvoiceLineRow, InvoiceLineType, InvoiceRow, InvoiceStatus,
        mock::{MockData, MockDataInserts, mock_item_a, mock_item_b, mock_store_a},
        test_db::setup_all_with_data,
    };

    fn prescription(id: &str, day: u32) -> InvoiceRow {
        InvoiceRow {
            id: id.to_string(),
            name_id: "name_store_b".to_string(),
            store_id: mock_store_a().id,
            r#type: InvoiceType::Prescription,
            status: InvoiceStatus::Verified,
            picked_datetime: NaiveDate::from_ymd_opt(2024, 1, day)
                .unwrap()
                .and_hms_opt(10, 0, 0),
            ..Default::default()
        }
    }

    fn line(invoice_id: &str, item_id: String, r#type: InvoiceLineType) -> InvoiceLineRow {
        InvoiceLineRow {
            id: format!("{invoice_id}_line"),
            invoice_id: invoice_id.to_string(),
            item_id,
            pack_size: 1.0,
            number_of_packs: 40.0,
            r#type,
            ..Default::default()
        }
    }

    #[actix_rt::test]
    async fn query_items_with_consumption_leaves_out_cancelled() {
        // Item A: dispensed 40, then the prescription was cancelled (+40 back) => nets to 0
        // Item B: dispensed 40 => consumption
        let (_, connection, _, _) = setup_all_with_data(
            "query_items_with_consumption_leaves_out_cancelled",
            MockDataInserts::none().stores().name_store_joins().items(),
            MockData {
                invoices: vec![
                    prescription("item_a_dispensed", 9),
                    prescription("item_a_reversal", 9),
                    prescription("item_b_dispensed", 10),
                ],
                invoice_lines: vec![
                    line(
                        "item_a_dispensed",
                        mock_item_a().id,
                        InvoiceLineType::StockOut,
                    ),
                    line(
                        "item_a_reversal",
                        mock_item_a().id,
                        InvoiceLineType::StockIn,
                    ),
                    line(
                        "item_b_dispensed",
                        mock_item_b().id,
                        InvoiceLineType::StockOut,
                    ),
                ],
                ..Default::default()
            },
        )
        .await;

        let filter = ConsumptionFilter::new().store_id(EqualFilter::equal_to(mock_store_a().id));

        // The view keeps every movement, signed
        let mut item_a_rows: Vec<f64> = ConsumptionRepository::new(&connection)
            .query(Some(
                filter
                    .clone()
                    .item_id(EqualFilter::equal_to(mock_item_a().id)),
            ))
            .unwrap()
            .into_iter()
            .map(|row| row.quantity)
            .collect();
        item_a_rows.sort_by(f64::total_cmp);
        assert_eq!(item_a_rows, vec![-40.0, 40.0]);

        let items = ConsumptionRepository::new(&connection)
            .query_items_with_consumption(Some(filter))
            .unwrap();
        assert_eq!(items, vec![mock_item_b().id]);
    }
}
