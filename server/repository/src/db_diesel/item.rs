use super::stocktake_row::{StocktakeStatus, stocktake};
use super::{
    DBType, ItemRow, ItemType, StorageConnection, UnitRow, invoice_line_row::invoice_line,
    item_category_row::item_category_join, item_row::item, master_list_line_row::master_list_line,
    master_list_name_join::master_list_name_join, master_list_row::master_list,
    program_row::program, requisition_line_row::requisition_line,
    stock_on_hand::store_stock_on_hand, stocktake_line_row::stocktake_line, store_row::store,
    unit_row::unit,
};

use chrono::NaiveDateTime;

use diesel::{
    dsl::{IntoBoxed, LeftJoin, not},
    prelude::*,
};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{
    EqualFilter, Pagination, Sort, StringFilter,
    category_row::category,
    diesel_macros::{
        apply_equal_filter, apply_sort, apply_sort_no_case, apply_string_filter,
        apply_string_or_filter,
    },
    dynamic_query_filter::create_condition,
    item_store_join::item_store_join,
    repository_error::RepositoryError,
};

#[derive(PartialEq, Debug, Clone, Default)]
pub struct Item {
    pub item_row: ItemRow,
    pub unit_row: Option<UnitRow>,
}

pub enum ItemSortField {
    Name,
    Code,
    Type,
}

pub type ItemSort = Sort<ItemSortField>;

#[derive(Clone, Default, Debug, TS, Serialize, PartialEq, Deserialize)]
pub struct ItemFilter {
    #[ts(optional)]
    pub id: Option<EqualFilter<String>>,
    #[ts(optional)]
    pub name: Option<StringFilter>,
    #[ts(optional)]
    pub code: Option<StringFilter>,
    #[ts(optional)]
    pub r#type: Option<EqualFilter<ItemType>>,
    #[ts(optional)]
    pub category_id: Option<String>,
    #[ts(optional)]
    pub category_name: Option<String>,
    /// If true it only returns ItemAndMasterList that have a name join row (ignored if is_visible_or_on_hand is true!)
    #[ts(optional)]
    pub is_visible: Option<bool>,
    /// If true it returns ItemAndMasterList that have a name join row (including items with no stock), or items with stock on hand
    #[ts(optional)]
    pub is_visible_or_on_hand: Option<bool>,
    /// Return items with stock on hand, including non-visible items (ignored if is_visible_or_on_hand is true!)
    #[ts(optional)]
    pub has_stock_on_hand: Option<bool>,
    #[ts(optional)]
    pub code_or_name: Option<StringFilter>,
    #[ts(optional)]
    pub is_active: Option<bool>,
    /// If true it returns active items, and inactive items with stock on hand. With
    /// is_visible_or_on_hand, an item with stock is offered whether it's visible or active.
    #[ts(optional)]
    pub is_active_or_on_hand: Option<bool>,
    #[ts(optional)]
    pub is_vaccine: Option<bool>,
    #[ts(optional)]
    pub master_list_id: Option<EqualFilter<String>>,
    #[ts(optional)]
    pub is_program_item: Option<bool>,
    #[ts(optional)]
    pub ignore_for_orders: Option<bool>,
    #[ts(optional)]
    pub min_months_of_stock: Option<f64>,
    #[ts(optional)]
    pub max_months_of_stock: Option<f64>,
    #[ts(optional)]
    pub with_recent_consumption: Option<bool>,
    #[ts(optional)]
    pub products_at_risk_of_being_out_of_stock: Option<bool>,
    pub universal_code: Option<StringFilter>,
    #[ts(optional)]
    pub not_in_record: Option<ItemNotInRecordFilter>,
    /// Items with no counted line in a finalised stocktake of this store since the given
    /// datetime, including items never counted in this store
    #[ts(optional)]
    pub not_counted_since: Option<NaiveDateTime>,

    /// Client-provided dynamic filter AST (currently property conditions only).
    /// ANDs with the other filters. Keys must be validated against the "item"
    /// table scope's allowed property keys in the service layer.
    #[ts(skip)]
    pub dynamic_filter: Option<ItemCondition::Inner>,
}

/// Excludes items already present as a line on the given record.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct ItemNotInRecordFilter {
    pub record: ItemNotInRecordType,
    pub id: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
pub enum ItemNotInRecordType {
    Stocktake,
    Requisition,
    Invoice,
}

// Dynamic query filter for the item table, applied to joined queries via an
// `item::id.eq_any(subquery)` sub-select.
create_condition!(
    ItemCondition,
    item::table,
    (CustomField, custom_fields, item::custom_fields),
);

impl ItemFilter {
    pub fn new() -> ItemFilter {
        Self::default()
    }

    pub fn id(mut self, filter: EqualFilter<String>) -> Self {
        self.id = Some(filter);
        self
    }

    pub fn name(mut self, filter: StringFilter) -> Self {
        self.name = Some(filter);
        self
    }

    pub fn code(mut self, filter: StringFilter) -> Self {
        self.code = Some(filter);
        self
    }

    pub fn r#type(mut self, filter: EqualFilter<ItemType>) -> Self {
        self.r#type = Some(filter);
        self
    }

    pub fn category_id(mut self, filter: String) -> Self {
        self.category_id = Some(filter);
        self
    }

    pub fn category_name(mut self, filter: String) -> Self {
        self.category_name = Some(filter);
        self
    }

    pub fn is_visible(mut self, value: bool) -> Self {
        self.is_visible = Some(value);
        self
    }

    pub fn code_or_name(mut self, filter: StringFilter) -> Self {
        self.code_or_name = Some(filter);
        self
    }

    pub fn is_active(mut self, value: bool) -> Self {
        self.is_active = Some(value);
        self
    }

    pub fn is_active_or_on_hand(mut self, value: bool) -> Self {
        self.is_active_or_on_hand = Some(value);
        self
    }

    pub fn is_vaccine(mut self, value: bool) -> Self {
        self.is_vaccine = Some(value);
        self
    }

    pub fn has_stock_on_hand(mut self, value: bool) -> Self {
        self.has_stock_on_hand = Some(value);
        self
    }

    pub fn visible_or_on_hand(mut self, value: bool) -> Self {
        self.is_visible_or_on_hand = Some(value);
        self
    }

    pub fn is_program_item(mut self, value: bool) -> Self {
        self.is_program_item = Some(value);
        self
    }

    pub fn ignore_for_orders(mut self, value: bool) -> Self {
        self.ignore_for_orders = Some(value);
        self
    }

    pub fn universal_code(mut self, filter: StringFilter) -> Self {
        self.universal_code = Some(filter);
        self
    }

    pub fn dynamic_filter(mut self, condition: ItemCondition::Inner) -> Self {
        self.dynamic_filter = Some(condition);
        self
    }

    pub fn not_counted_since(mut self, value: NaiveDateTime) -> Self {
        self.not_counted_since = Some(value);
        self
    }

    pub fn not_in_record(mut self, filter: ItemNotInRecordFilter) -> Self {
        self.not_in_record = Some(filter);
        self
    }
}

type ItemAndUnit = (ItemRow, Option<UnitRow>);

pub struct ItemRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> ItemRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        ItemRepository { connection }
    }

    pub fn count(
        &self,
        store_id: String,
        filter: Option<ItemFilter>,
    ) -> Result<i64, RepositoryError> {
        let query = Self::create_filtered_query(store_id, filter);

        Ok(query
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    pub fn query_one(
        &self,
        store_id: Option<String>,
        filter: ItemFilter,
    ) -> Result<Option<Item>, RepositoryError> {
        Ok(self.query_by_filter(filter, store_id)?.pop())
    }

    pub fn query_by_filter(
        &self,
        filter: ItemFilter,
        store_id: Option<String>,
    ) -> Result<Vec<Item>, RepositoryError> {
        self.query(Pagination::all(), Some(filter), None, store_id)
    }

    pub fn query(
        &self,
        pagination: Pagination,
        filter: Option<ItemFilter>,
        sort: Option<ItemSort>,
        store_id: Option<String>,
    ) -> Result<Vec<Item>, RepositoryError> {
        let mut query = Self::create_filtered_query(store_id.unwrap_or_default(), filter);

        if let Some(sort) = sort {
            match sort.key {
                ItemSortField::Name => {
                    apply_sort_no_case!(query, sort, item::name);
                }
                ItemSortField::Code => {
                    apply_sort_no_case!(query, sort, item::code);
                }
                ItemSortField::Type => {
                    apply_sort!(query, sort, item::type_);
                }
            }
        }

        // Stable tiebreaker so paginated results don't shuffle or drop rows
        // when the primary sort column has ties.
        let final_query = query
            .then_order_by(item::id.asc())
            .offset(pagination.offset as i64)
            .limit(pagination.limit as i64);

        // Debug diesel query
        // log::info!(
        //     "{}",
        //     diesel::debug_query::<DBType, _>(&final_query).to_string()
        // );

        let result = final_query.load::<ItemAndUnit>(self.connection.lock().connection())?;

        Ok(result.into_iter().map(to_domain).collect())
    }

    pub fn create_filtered_query(store_id: String, filter: Option<ItemFilter>) -> BoxedItemQuery {
        let mut query = item::table.left_join(unit::table).into_boxed();

        if let Some(f) = filter {
            let ItemFilter {
                id,
                name,
                code,
                r#type,
                category_id,
                category_name,
                is_visible,
                code_or_name,
                is_active,
                is_active_or_on_hand,
                is_vaccine,
                has_stock_on_hand,
                is_visible_or_on_hand,
                master_list_id,
                is_program_item,
                ignore_for_orders,
                universal_code,
                not_in_record,
                not_counted_since,
                dynamic_filter,
                // Implementing these MOS filters requires consumption data, so they are handled in the service layer.
                max_months_of_stock: _,
                min_months_of_stock: _,
                with_recent_consumption: _,
                products_at_risk_of_being_out_of_stock: _,
            } = f;

            // or filter need to be applied before and filters
            if code_or_name.is_some() {
                apply_string_filter!(query, code_or_name.clone(), item::code);
                apply_string_or_filter!(query, code_or_name, item::name);
            }

            apply_equal_filter!(query, id, item::id);
            apply_string_filter!(query, code, item::code);
            apply_string_filter!(query, name, item::name);
            apply_equal_filter!(query, r#type, item::type_);
            apply_string_filter!(query, universal_code, item::universal_code);

            // The condition compiles against the bare item table, so apply it
            // to this joined query through a sub-select
            if let Some(condition) = dynamic_filter {
                let item_ids = item::table
                    .filter(condition.to_boxed())
                    .select(item::id)
                    .into_boxed();
                query = query.filter(item::id.eq_any(item_ids));
            }

            if let Some(is_active) = is_active {
                query = query.filter(item::is_active.eq(is_active));
            }

            if let Some(is_vaccine) = is_vaccine {
                query = query.filter(item::is_vaccine.eq(is_vaccine));
            }

            if let Some(category_id) = category_id {
                let item_ids_for_category_id = item_category_join::table
                    .select(item_category_join::item_id)
                    .filter(item_category_join::category_id.eq(category_id.clone()))
                    .into_boxed();

                query = query.filter(item::id.eq_any(item_ids_for_category_id));
            }

            if let Some(category_name) = category_name {
                let item_ids_for_category_name = item_category_join::table
                    .inner_join(
                        category::table.on(category::id.eq(item_category_join::category_id)),
                    )
                    .select(item_category_join::item_id)
                    .filter(category::name.eq(category_name.clone()))
                    .into_boxed();

                query = query.filter(item::id.eq_any(item_ids_for_category_name));
            }

            let visible_item_ids = master_list_line::table
                .select(master_list_line::item_id)
                .inner_join(
                    master_list::table.on(master_list::id.eq(master_list_line::master_list_id)),
                )
                .inner_join(
                    master_list_name_join::table
                        .on(master_list_name_join::master_list_id.eq(master_list::id)),
                )
                .inner_join(
                    store::table.on(store::name_id
                        .eq(master_list_name_join::name_id)
                        .and(store::id.eq(store_id.clone()))),
                )
                .filter(store::id.eq(store_id.clone()));

            let item_ids_with_stock_on_hand = store_stock_on_hand::table
                .select(store_stock_on_hand::item_id)
                .filter(
                    store_stock_on_hand::available_stock_on_hand
                        .gt(0.0)
                        .and(store_stock_on_hand::store_id.eq(store_id.clone())),
                )
                .group_by(store_stock_on_hand::item_id);

            // Not handling Some(false), as for is_visible_or_on_hand
            if is_active_or_on_hand == Some(true) {
                query = query.filter(
                    item::is_active
                        .eq(true)
                        .or(item::id.eq_any(item_ids_with_stock_on_hand.clone().into_boxed())),
                );
            }

            query = match (is_visible_or_on_hand, has_stock_on_hand) {
                // visible items AND non-visible items with stock on hand
                (Some(true), _) => query.filter(
                    item::id
                        .eq_any(visible_item_ids.clone().into_boxed())
                        .or(item::id.eq_any(item_ids_with_stock_on_hand.clone().into_boxed())),
                ),
                // Not handling Some(false) of is_visible_or_on_hand here - no use case for returning non-visible items
                // Items with stock on hand
                (_, Some(true)) => {
                    query.filter(item::id.eq_any(item_ids_with_stock_on_hand.clone().into_boxed()))
                }

                // Items with no stock on hand
                (_, Some(false)) => query.filter(not(
                    item::id.eq_any(item_ids_with_stock_on_hand.clone().into_boxed())
                )),

                // no stock_on_hand filters
                (_, _) => query,
            };

            query = match (is_visible_or_on_hand, is_visible) {
                // visible items AND non-visible items with stock on hand
                (Some(true), _) => query.filter(
                    item::id
                        .eq_any(visible_item_ids.into_boxed())
                        .or(item::id.eq_any(item_ids_with_stock_on_hand.into_boxed())),
                ),
                // visible items
                (_, Some(true)) => query.filter(item::id.eq_any(visible_item_ids.into_boxed())),

                // invisible items
                (_, Some(false)) => {
                    query.filter(not(item::id.eq_any(visible_item_ids.into_boxed())))
                }

                // no visibility filters
                (_, _) => query,
            };

            if let Some(is_program_item_filter) = is_program_item {
                let program_master_list_ids = program::table
                    .select(program::master_list_id)
                    .filter(
                        program::master_list_id
                            .is_not_null()
                            .and(program::deleted_datetime.is_null()),
                    )
                    .distinct()
                    .into_boxed();

                let program_item_ids = master_list_line::table
                    .select(master_list_line::item_id)
                    .filter(
                        master_list_line::master_list_id
                            .nullable()
                            .eq_any(program_master_list_ids),
                    )
                    .distinct()
                    .into_boxed();

                if is_program_item_filter {
                    query = query.filter(item::id.eq_any(program_item_ids));
                } else {
                    query = query.filter(not(item::id.eq_any(program_item_ids)));
                }
            }

            if let Some(master_list_id_filter) = master_list_id {
                let mut sub_query = master_list_line::table
                    .select(master_list_line::item_id)
                    .into_boxed();
                apply_equal_filter!(
                    sub_query,
                    Some(master_list_id_filter),
                    master_list_line::master_list_id
                );
                query = query.filter(item::id.eq_any(sub_query));
            };

            if let Some(ignore_for_orders) = ignore_for_orders {
                let ignored_item_ids = item_store_join::table
                    .select(item_store_join::item_id)
                    .filter(item_store_join::store_id.eq(store_id.clone()))
                    .filter(item_store_join::ignore_for_orders.eq(true))
                    .into_boxed();

                query = if ignore_for_orders {
                    query.filter(item::id.eq_any(ignored_item_ids))
                } else {
                    query.filter(not(item::id.eq_any(ignored_item_ids)))
                };
            }

            if let Some(ItemNotInRecordFilter {
                record,
                id: record_id,
            }) = not_in_record
            {
                query = match record {
                    ItemNotInRecordType::Stocktake => {
                        let item_ids_in_stocktake = stocktake_line::table
                            .select(stocktake_line::item_id)
                            .filter(stocktake_line::stocktake_id.eq(record_id))
                            .into_boxed();
                        query.filter(item::id.ne_all(item_ids_in_stocktake))
                    }
                    ItemNotInRecordType::Requisition => {
                        let item_ids_in_requisition = requisition_line::table
                            .select(requisition_line::item_id)
                            .filter(requisition_line::requisition_id.eq(record_id))
                            .into_boxed();
                        query.filter(item::id.ne_all(item_ids_in_requisition))
                    }
                    ItemNotInRecordType::Invoice => {
                        let item_ids_in_invoice = invoice_line::table
                            .select(invoice_line::item_id)
                            .filter(invoice_line::invoice_id.eq(record_id))
                            .into_boxed();
                        query.filter(item::id.ne_all(item_ids_in_invoice))
                    }
                };
            }

            if let Some(since) = not_counted_since {
                // A synced stocktake can be finalised without a finalised datetime, so
                // fall back to when it was created rather than read its items as never
                // counted. A line with no counted packs (left in by a stocktake
                // finalised in legacy mSupply) isn't a count.
                let item_ids_counted_since = stocktake_line::table
                    .inner_join(stocktake::table)
                    .select(stocktake_line::item_id)
                    .filter(stocktake::store_id.eq(store_id.clone()))
                    .filter(stocktake::status.eq(StocktakeStatus::Finalised))
                    .filter(stocktake_line::counted_number_of_packs.is_not_null())
                    .filter(
                        stocktake::finalised_datetime
                            .ge(since)
                            .or(stocktake::finalised_datetime
                                .is_null()
                                .and(stocktake::created_datetime.ge(since))),
                    )
                    .into_boxed();
                query = query.filter(item::id.ne_all(item_ids_counted_since));
            }
        }
        query
    }
}

fn to_domain((item_row, unit_row): ItemAndUnit) -> Item {
    Item { item_row, unit_row }
}

type BoxedItemQuery = IntoBoxed<'static, LeftJoin<item::table, unit::table>, DBType>;

impl Item {
    pub fn unit_name(&self) -> Option<&str> {
        self.unit_row
            .as_ref()
            .map(|unit_row| unit_row.name.as_str())
    }
}

impl ItemType {
    pub fn equal_to(&self) -> EqualFilter<Self> {
        EqualFilter {
            equal_to: Some(self.clone()),
            ..Default::default()
        }
    }

    pub fn not_equal_to(&self) -> EqualFilter<Self> {
        EqualFilter {
            not_equal_to: Some(self.clone()),
            ..Default::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use std::convert::TryFrom;

    use chrono::{Duration, NaiveDate};

    use crate::{
        EqualFilter, InvoiceLineRow, InvoiceRow, ItemFilter, ItemLinkRowRepository, ItemRepository,
        ItemRow, ItemRowRepository, ItemStoreJoinRow, ItemStoreJoinRowRepository,
        ItemStoreJoinRowRepositoryTrait, ItemType, MasterListLineRow, MasterListLineRowRepository,
        MasterListNameJoinRepository, MasterListNameJoinRow, MasterListRow,
        MasterListRowRepository, NameRow, NameRowRepository, Pagination, RequisitionLineRow,
        RequisitionRow, StockLineRow, StockLineRowRepository, StocktakeLineRow, StocktakeRow,
        StocktakeStatus, StoreRow, StoreRowRepository, StringFilter,
        mock::{
            MockData, MockDataInserts, mock_item_a, mock_item_b, mock_item_c, mock_item_d,
            mock_item_e, mock_item_f, mock_item_g, mock_item_link_from_item,
            mock_item_universal_code, mock_name_a, mock_store_a, mock_store_b,
        },
        test_db,
    };

    use super::{Item, ItemNotInRecordFilter, ItemNotInRecordType, ItemSort, ItemSortField};

    impl PartialEq<ItemRow> for Item {
        fn eq(&self, other: &ItemRow) -> bool {
            self.item_row.id == other.id
                && self.item_row.name == other.name
                && self.item_row.code == other.code
        }
    }

    // TODO this is very repetitive, although it's ok for tests to be 'wet' I think we can do better (and still have readable tests)
    fn data() -> Vec<ItemRow> {
        let mut rows = Vec::new();
        for index in 0..200 {
            rows.push(ItemRow {
                id: format!("id{index:05}"),
                name: format!("name{index}"),
                code: format!("code{index}"),
                r#type: ItemType::Stock,
                ..Default::default()
            });
        }
        rows
    }

    #[actix_rt::test]
    async fn test_item_query_repository() {
        // Prepare
        let (_, storage_connection, _, _) =
            test_db::setup_all("test_item_query_repository", MockDataInserts::none()).await;

        let rows = data();
        for row in rows.iter() {
            ItemRowRepository::new(&storage_connection)
                .upsert_one(row)
                .unwrap();
        }

        let item_query_repository = ItemRepository::new(&storage_connection);

        // Test
        // .count()
        assert_eq!(
            usize::try_from(item_query_repository.count("".to_string(), None).unwrap()).unwrap(),
            rows.len()
        );

        // .query, no pagination (default) - gets all items
        assert_eq!(
            item_query_repository
                .query(Pagination::new(), None, None, None)
                .unwrap()
                .len(),
            200
        );

        // .query, pagination (offset 10)
        let result = item_query_repository
            .query(
                Pagination {
                    offset: 10,
                    limit: 100,
                },
                None,
                None,
                None,
            )
            .unwrap();
        assert_eq!(result.len(), 100);
        assert_eq!(result[0], rows[10]);
        assert_eq!(result[99], rows[109]);

        // .query, pagination (first 10)
        let result = item_query_repository
            .query(
                Pagination {
                    offset: 0,
                    limit: 10,
                },
                None,
                None,
                None,
            )
            .unwrap();
        assert_eq!(result.len(), 10);
        assert_eq!((*result.last().unwrap()), rows[9]);

        // .query, pagination (offset 150, first 90) <- more then records in table
        let result = item_query_repository
            .query(
                Pagination {
                    offset: 150,
                    limit: 90,
                },
                None,
                None,
                None,
            )
            .unwrap();
        assert_eq!(result.len(), rows.len() - 150);
        assert_eq!((*result.last().unwrap()), (*rows.last().unwrap()));
    }

    #[actix_rt::test]
    async fn test_item_query_filter_repository() {
        let (_, storage_connection, _, _) = test_db::setup_all(
            "test_item_query_filter_repository",
            MockDataInserts::none()
                .units()
                .items()
                .names()
                .full_master_lists(),
        )
        .await;
        let item_query_repository = ItemRepository::new(&storage_connection);

        // test any id filter:
        let results = item_query_repository
            .query(
                Pagination::new(),
                Some(
                    ItemFilter::new()
                        .id(EqualFilter::equal_any(vec![
                            "item_b".to_string(),
                            "item_c".to_string(),
                        ]))
                        // query invisible rows
                        .is_visible(false),
                ),
                None,
                Some("store_a".to_string()),
            )
            .unwrap();
        assert_eq!(results.len(), 2);

        // test code_or_name
        let results = item_query_repository
            .query(
                Pagination::new(),
                Some(ItemFilter::new().code_or_name(StringFilter::equal_to(&mock_item_b().name))),
                None,
                Some("store_a".to_string()),
            )
            .unwrap();
        assert_eq!(results[0].item_row.id, mock_item_b().id);
        let results = item_query_repository
            .query(
                Pagination::new(),
                Some(ItemFilter::new().code_or_name(StringFilter::equal_to(&mock_item_b().code))),
                None,
                Some("store_a".to_string()),
            )
            .unwrap();
        assert_eq!(results[0].item_row.id, mock_item_b().id);
        // no result when having an `AND code is "does not exist"` clause
        let results = item_query_repository
            .query(
                Pagination::new(),
                Some(
                    ItemFilter::new()
                        .code(StringFilter::equal_to("does not exist"))
                        .code_or_name(StringFilter::equal_to(&mock_item_b().name)),
                ),
                None,
                Some("store_a".to_string()),
            )
            .unwrap();
        assert_eq!(results.len(), 0);

        // test universal code filter
        let results = item_query_repository
            .query(
                Pagination::new(),
                Some(
                    ItemFilter::new().universal_code(StringFilter::equal_to(
                        &mock_item_universal_code()
                            .universal_code
                            .unwrap_or_default(),
                    )),
                ),
                None,
                Some("store_a".to_string()),
            )
            .unwrap();
        assert_eq!(results[0].item_row.id, mock_item_universal_code().id);

        // no result when `AND universal code is "does not exist"` clause
        let results = item_query_repository
            .query(
                Pagination::new(),
                Some(ItemFilter::new().universal_code(StringFilter::equal_to("does not exist"))),
                None,
                Some("store_a".to_string()),
            )
            .unwrap();
        assert_eq!(results.len(), 0);
    }

    #[actix_rt::test]
    async fn test_item_query_filter_ignore_for_orders() {
        let (_, storage_connection, _, _) = test_db::setup_all(
            "test_item_query_filter_ignore_for_orders",
            MockDataInserts::none().units().items().names().stores(),
        )
        .await;
        let joins = ItemStoreJoinRowRepository::new(&storage_connection);
        joins
            .upsert_one(&ItemStoreJoinRow {
                id: "join_a".to_string(),
                store_id: mock_store_a().id,
                item_id: mock_item_a().id,
                ignore_for_orders: true,
                ..Default::default()
            })
            .unwrap();
        joins
            .upsert_one(&ItemStoreJoinRow {
                id: "join_b".to_string(),
                store_id: mock_store_a().id,
                item_id: mock_item_b().id,
                ignore_for_orders: false,
                ..Default::default()
            })
            .unwrap();

        let repository = ItemRepository::new(&storage_connection);
        let ids = |ignore_for_orders: bool| -> Vec<String> {
            let mut ids: Vec<String> = repository
                .query(
                    Pagination::new(),
                    Some(
                        ItemFilter::new()
                            .id(EqualFilter::equal_any(vec![
                                mock_item_a().id,
                                mock_item_b().id,
                                mock_item_c().id,
                            ]))
                            .is_visible(false)
                            .ignore_for_orders(ignore_for_orders),
                    ),
                    None,
                    Some(mock_store_a().id),
                )
                .unwrap()
                .into_iter()
                .map(|item| item.item_row.id)
                .collect();
            ids.sort();
            ids
        };

        assert_eq!(ids(true), vec![mock_item_a().id]);
        assert_eq!(ids(false), vec![mock_item_b().id, mock_item_c().id]);
    }

    // TODO not sure where this fits, seems like this unit test has a lot of dependencies
    // I think test snapshot-like functionality is need ?

    // Really wanted to test visibility join, so added here for now

    #[actix_rt::test]
    async fn test_item_query_repository_visibility() {
        // Prepare
        let (_, storage_connection, _, _) = test_db::setup_all(
            "test_item_query_repository_visibility",
            MockDataInserts::none(),
        )
        .await;

        let item_rows = vec![
            ItemRow {
                id: "item1".to_string(),
                name: "name1".to_string(),
                code: "name1".to_string(),
                r#type: ItemType::Stock,
                ..Default::default()
            },
            ItemRow {
                id: "item2".to_string(),
                name: "name2".to_string(),
                code: "name2".to_string(),
                r#type: ItemType::Stock,
                ..Default::default()
            },
            ItemRow {
                id: "item3".to_string(),
                name: "name3".to_string(),
                code: "name3".to_string(),
                r#type: ItemType::Stock,
                ..Default::default()
            },
            ItemRow {
                id: "item4".to_string(),
                name: "name4".to_string(),
                code: "name4".to_string(),
                r#type: ItemType::Stock,
                ..Default::default()
            },
            ItemRow {
                id: "item5".to_string(),
                name: "name5".to_string(),
                code: "name5".to_string(),
                r#type: ItemType::Stock,
                ..Default::default()
            },
        ];

        let item_link_rows = vec![
            mock_item_link_from_item(&item_rows[0]),
            mock_item_link_from_item(&item_rows[1]),
            mock_item_link_from_item(&item_rows[2]),
            mock_item_link_from_item(&item_rows[3]),
            mock_item_link_from_item(&item_rows[4]),
        ];

        let master_list_rows = vec![
            MasterListRow {
                id: "master_list1".to_string(),
                name: "".to_string(),
                code: "".to_string(),
                description: "".to_string(),
                is_active: true,
                ..Default::default()
            },
            MasterListRow {
                id: "master_list2".to_string(),
                name: "".to_string(),
                code: "".to_string(),
                description: "".to_string(),
                is_active: true,
                ..Default::default()
            },
        ];

        let master_list_line_rows = vec![
            MasterListLineRow {
                id: "id1".to_string(),
                item_id: "item1".to_string(),
                master_list_id: "master_list1".to_string(),
                ..Default::default()
            },
            MasterListLineRow {
                id: "id2".to_string(),
                item_id: "item2".to_string(),
                master_list_id: "master_list1".to_string(),
                ..Default::default()
            },
            MasterListLineRow {
                id: "id3".to_string(),
                item_id: "item3".to_string(),
                master_list_id: "master_list2".to_string(),
                ..Default::default()
            },
            MasterListLineRow {
                id: "id4".to_string(),
                item_id: "item4".to_string(),
                master_list_id: "master_list2".to_string(),
                ..Default::default()
            },
        ];

        let name_row = NameRow {
            id: "name1".to_string(),
            name: "".to_string(),
            code: "".to_string(),
            is_supplier: true,
            is_customer: true,
            ..Default::default()
        };

        let store_row = StoreRow {
            id: "name1_store".to_string(),
            name_id: "name1".to_string(),
            ..Default::default()
        };

        let master_list_name_join_1 = MasterListNameJoinRow {
            id: "id1".to_string(),
            name_id: "name1".to_string(),
            master_list_id: "master_list1".to_string(),
        };

        for row in item_rows.iter() {
            ItemRowRepository::new(&storage_connection)
                .upsert_one(row)
                .unwrap();
        }

        for row in item_link_rows.iter() {
            ItemLinkRowRepository::new(&storage_connection)
                .upsert_one(row)
                .unwrap();
        }

        for row in master_list_rows {
            MasterListRowRepository::new(&storage_connection)
                .upsert_one(&row)
                .unwrap();
        }

        for row in master_list_line_rows {
            MasterListLineRowRepository::new(&storage_connection)
                .upsert_one(&row)
                .unwrap();
        }

        NameRowRepository::new(&storage_connection)
            .upsert_one(&name_row)
            .unwrap();

        StoreRowRepository::new(&storage_connection)
            .upsert_one(&store_row)
            .unwrap();

        // Before adding any joins
        let results0 = ItemRepository::new(&storage_connection)
            .query(Pagination::new(), None, None, None)
            .unwrap();

        assert_eq!(results0, item_rows);

        // item1 and item2 visible
        MasterListNameJoinRepository::new(&storage_connection)
            .upsert_one(&master_list_name_join_1)
            .unwrap();

        // test is_visible filter:
        let results = ItemRepository::new(&storage_connection)
            .query(
                Pagination::new(),
                // query invisible rows
                Some(ItemFilter::new().is_visible(false)),
                None,
                Some("name1_store".to_string()),
            )
            .unwrap();
        assert_eq!(results.len(), 3);
        // get visible rows
        let results = ItemRepository::new(&storage_connection)
            .query(
                Pagination::new(),
                Some(ItemFilter::new().is_visible(true)),
                None,
                Some("name1_store".to_string()),
            )
            .unwrap();
        assert_eq!(results.len(), 2);

        // Test has_stock_on_hand filter

        // Add stock for item 3 (which is invisible)
        StockLineRowRepository::new(&storage_connection)
            .upsert_one(&StockLineRow {
                id: "stock_line_for_item_3".to_string(),
                item_id: "item3".to_string(),
                store_id: "name1_store".to_string(),
                available_number_of_packs: 5.0,
                pack_size: 1.0,
                ..Default::default()
            })
            .unwrap();

        // get visible rows + non visible rows with stock on hand
        let results = ItemRepository::new(&storage_connection)
            .query(
                Pagination::new(),
                Some(ItemFilter::new().is_visible(true).visible_or_on_hand(true)),
                None,
                Some("name1_store".to_string()),
            )
            .unwrap();

        // item 1 & 2 == visible, item 3 == has stock
        assert_eq!(
            results
                .into_iter()
                .map(|r| r.item_row.id)
                .collect::<Vec<String>>(),
            vec!["item1", "item2", "item3"]
        );

        // Make sure stock on hand filter applies to only one store
        let results = ItemRepository::new(&storage_connection)
            .query(
                Pagination::new(),
                Some(ItemFilter::new().visible_or_on_hand(true)),
                None,
                Some("some other store".to_string()),
            )
            .unwrap();

        assert_eq!(results.len(), 0);

        // has_stock_on_hand: item 3 is the only item with stock
        let ids = |filter: ItemFilter| -> Vec<String> {
            ItemRepository::new(&storage_connection)
                .query(
                    Pagination::new(),
                    Some(filter),
                    None,
                    Some("name1_store".to_string()),
                )
                .unwrap()
                .into_iter()
                .map(|r| r.item_row.id)
                .collect()
        };
        assert_eq!(
            ids(ItemFilter::new().has_stock_on_hand(true)),
            vec!["item3"]
        );
        assert_eq!(
            ids(ItemFilter::new().has_stock_on_hand(false)),
            item_rows
                .iter()
                .map(|r| r.id.clone())
                .filter(|id| id != "item3")
                .collect::<Vec<String>>()
        );

        // An inactive item with stock is offered as a non-visible one with stock is
        for id in ["item1", "item3"] {
            let row = item_rows.iter().find(|r| r.id == id).unwrap();
            ItemRowRepository::new(&storage_connection)
                .upsert_one(&ItemRow {
                    is_active: false,
                    ..row.clone()
                })
                .unwrap();
        }
        assert_eq!(
            ids(ItemFilter::new()
                .visible_or_on_hand(true)
                .is_active_or_on_hand(true)),
            vec!["item2", "item3"]
        );
        assert_eq!(
            ids(ItemFilter::new().visible_or_on_hand(true).is_active(true)),
            vec!["item2"]
        );
    }

    /// `is_program_item(false)` is the complement of `is_program_item(true)`.
    #[actix_rt::test]
    async fn test_item_query_filter_is_program_item() {
        let (_, storage_connection, _, _) = test_db::setup_all(
            "test_item_query_filter_is_program_item",
            MockDataInserts::all(),
        )
        .await;
        let ids = |filter: Option<ItemFilter>| -> Vec<String> {
            let mut ids: Vec<String> = ItemRepository::new(&storage_connection)
                .query(Pagination::all(), filter, None, None)
                .unwrap()
                .into_iter()
                .map(|r| r.item_row.id)
                .collect();
            ids.sort();
            ids
        };

        let all = ids(None);
        let program = ids(Some(ItemFilter::new().is_program_item(true)));
        let not_program = ids(Some(ItemFilter::new().is_program_item(false)));
        assert!(!program.is_empty()); // Sanity check
        assert!(!not_program.is_empty()); // Sanity check
        assert!(program.iter().all(|id| !not_program.contains(id)));
        let mut both = [program, not_program].concat();
        both.sort();
        assert_eq!(both, all);
    }

    #[actix_rt::test]
    async fn test_item_query_filter_not_in_record() {
        let stocktake = StocktakeRow {
            id: "not_in_record_stocktake".to_string(),
            store_id: mock_store_a().id,
            ..Default::default()
        };
        let other_stocktake = StocktakeRow {
            id: "not_in_record_other_stocktake".to_string(),
            ..stocktake.clone()
        };
        let requisition = RequisitionRow {
            id: "not_in_record_requisition".to_string(),
            name_id: mock_name_a().id,
            store_id: mock_store_a().id,
            ..Default::default()
        };
        let invoice = InvoiceRow {
            id: "not_in_record_invoice".to_string(),
            name_id: mock_name_a().id,
            store_id: mock_store_a().id,
            ..Default::default()
        };
        let stocktake_line = |id: &str, stocktake_id: &str, item_id: String| StocktakeLineRow {
            id: id.to_string(),
            stocktake_id: stocktake_id.to_string(),
            item_id,
            ..Default::default()
        };

        let (_, connection, _, _) = test_db::setup_all_with_data(
            "test_item_query_filter_not_in_record",
            MockDataInserts::none().names().stores().units().items(),
            MockData {
                stocktakes: vec![stocktake.clone(), other_stocktake.clone()],
                stocktake_lines: vec![
                    stocktake_line("stocktake_line_a", &stocktake.id, mock_item_a().id),
                    // Only the given record's lines exclude an item
                    stocktake_line(
                        "other_stocktake_line_b",
                        &other_stocktake.id,
                        mock_item_b().id,
                    ),
                ],
                requisitions: vec![requisition.clone()],
                requisition_lines: vec![RequisitionLineRow {
                    id: "requisition_line_b".to_string(),
                    requisition_id: requisition.id.clone(),
                    item_id: mock_item_b().id,
                    ..Default::default()
                }],
                invoices: vec![invoice.clone()],
                invoice_lines: vec![InvoiceLineRow {
                    id: "invoice_line_c".to_string(),
                    invoice_id: invoice.id.clone(),
                    item_id: mock_item_c().id,
                    ..Default::default()
                }],
                ..Default::default()
            },
        )
        .await;

        let repository = ItemRepository::new(&connection);
        let ids = |record: ItemNotInRecordType, id: &str| -> Vec<String> {
            let mut ids: Vec<String> = repository
                .query(
                    Pagination::new(),
                    Some(
                        ItemFilter::new()
                            .id(EqualFilter::equal_any(vec![
                                mock_item_a().id,
                                mock_item_b().id,
                                mock_item_c().id,
                            ]))
                            .is_visible(false)
                            .not_in_record(ItemNotInRecordFilter {
                                record,
                                id: id.to_string(),
                            }),
                    ),
                    None,
                    Some(mock_store_a().id),
                )
                .unwrap()
                .into_iter()
                .map(|item| item.item_row.id)
                .collect();
            ids.sort();
            ids
        };

        assert_eq!(
            ids(ItemNotInRecordType::Stocktake, &stocktake.id),
            vec![mock_item_b().id, mock_item_c().id]
        );
        assert_eq!(
            ids(ItemNotInRecordType::Requisition, &requisition.id),
            vec![mock_item_a().id, mock_item_c().id]
        );
        assert_eq!(
            ids(ItemNotInRecordType::Invoice, &invoice.id),
            vec![mock_item_a().id, mock_item_b().id]
        );
    }

    #[actix_rt::test]
    async fn test_item_query_filter_not_counted_since() {
        let since = NaiveDate::from_ymd_opt(2026, 6, 1)
            .unwrap()
            .and_hms_opt(0, 0, 0)
            .unwrap();
        let before = since - Duration::days(1);
        let after = since + Duration::days(1);

        let finalised = |id: &str, store_id: String, finalised_datetime| StocktakeRow {
            id: id.to_string(),
            store_id,
            status: StocktakeStatus::Finalised,
            created_datetime: before,
            finalised_datetime,
            ..Default::default()
        };
        let recent = finalised("recent", mock_store_a().id, Some(after));
        let old = finalised("old", mock_store_a().id, Some(before));
        // Synced finalised without a finalised datetime: created after `since`
        let no_finalised_datetime = StocktakeRow {
            created_datetime: after,
            ..finalised("no_finalised_datetime", mock_store_a().id, None)
        };
        let not_finalised = StocktakeRow {
            id: "not_finalised".to_string(),
            store_id: mock_store_a().id,
            created_datetime: after,
            ..Default::default()
        };
        let other_store = finalised("other_store", mock_store_b().id, Some(after));

        let line = |id: &str, stocktake_id: &str, item_id: String, counted: Option<f64>| {
            StocktakeLineRow {
                id: id.to_string(),
                stocktake_id: stocktake_id.to_string(),
                item_id,
                counted_number_of_packs: counted,
                ..Default::default()
            }
        };

        let (_, connection, _, _) = test_db::setup_all_with_data(
            "test_item_query_filter_not_counted_since",
            MockDataInserts::none().names().stores().units().items(),
            MockData {
                stocktakes: vec![
                    recent.clone(),
                    old.clone(),
                    no_finalised_datetime.clone(),
                    not_finalised.clone(),
                    other_store.clone(),
                ],
                stocktake_lines: vec![
                    // a: counted since -> excluded
                    line("line_a", &recent.id, mock_item_a().id, Some(1.0)),
                    // b: last counted before -> included
                    line("line_b", &old.id, mock_item_b().id, Some(1.0)),
                    // c: only in a stocktake that isn't finalised -> included
                    line("line_c", &not_finalised.id, mock_item_c().id, Some(1.0)),
                    // d: finalised with no finalised datetime, created since -> excluded
                    line(
                        "line_d",
                        &no_finalised_datetime.id,
                        mock_item_d().id,
                        Some(1.0),
                    ),
                    // e: on a finalised stocktake but never counted -> included
                    line("line_e", &recent.id, mock_item_e().id, None),
                    // f: counted since, but in another store -> included
                    line("line_f", &other_store.id, mock_item_f().id, Some(1.0)),
                ],
                ..Default::default()
            },
        )
        .await;

        let mut ids: Vec<String> = ItemRepository::new(&connection)
            .query(
                Pagination::new(),
                Some(
                    ItemFilter::new()
                        .id(EqualFilter::equal_any(vec![
                            mock_item_a().id,
                            mock_item_b().id,
                            mock_item_c().id,
                            mock_item_d().id,
                            mock_item_e().id,
                            mock_item_f().id,
                            mock_item_g().id,
                        ]))
                        .not_counted_since(since),
                ),
                None,
                Some(mock_store_a().id),
            )
            .unwrap()
            .into_iter()
            .map(|item| item.item_row.id)
            .collect();
        ids.sort();

        let mut expected = vec![
            mock_item_b().id,
            mock_item_c().id,
            mock_item_e().id,
            mock_item_f().id,
            // g: never in a stocktake -> included
            mock_item_g().id,
        ];
        expected.sort();
        assert_eq!(ids, expected);
    }

    #[actix_rt::test]
    async fn test_item_query_sort() {
        let (_, connection, _, _) =
            test_db::setup_all("test_item_query_sort", MockDataInserts::all()).await;
        let repo = ItemRepository::new(&connection);

        let mut items = repo.query(Pagination::new(), None, None, None).unwrap();

        let sorted = repo
            .query(
                Pagination::new(),
                None,
                Some(ItemSort {
                    key: ItemSortField::Name,
                    desc: None,
                }),
                None,
            )
            .unwrap();

        items.sort_by(|a, b| {
            a.item_row
                .name
                .to_lowercase()
                .cmp(&b.item_row.name.to_lowercase())
        });

        for (count, item) in items.iter().enumerate() {
            assert_eq!(
                item.item_row.name.clone().to_lowercase(),
                sorted[count].item_row.name.clone().to_lowercase(),
            );
        }

        let sorted = repo
            .query(
                Pagination::new(),
                None,
                Some(ItemSort {
                    key: ItemSortField::Code,
                    desc: Some(true),
                }),
                None,
            )
            .unwrap();

        items.sort_by(|b, a| {
            a.item_row
                .code
                .to_lowercase()
                .cmp(&b.item_row.code.to_lowercase())
        });

        for (count, item) in items.iter().enumerate() {
            assert_eq!(
                item.item_row.code.clone().to_lowercase(),
                sorted[count].item_row.code.clone().to_lowercase(),
            );
        }
    }
}
