use super::{
    DBType, LocationRow, MasterListFilter, MasterListLineFilter, StockLineRow, StorageConnection,
    campaign_row::campaign,
    item_row::item,
    item_variant::item_variant_row::{ItemVariantRow, item_variant},
    location_row::location,
    name_row::name,
    stock_line_row::stock_line,
    unit_row::{UnitRow, unit},
    vvm_status::vvm_status_row::{VVMStatusRow, vvm_status},
};

use crate::{
    DateFilter, EqualFilter, Item, ItemFilter, ItemRepository, ItemRow, ItemSort, ItemSortField,
    MasterListLineRepository, NameRow, Pagination, Sort, StringFilter,
    campaign_row::CampaignRow,
    diesel_extensions::OrderByExtensions,
    diesel_macros::{
        apply_date_filter, apply_equal_filter, apply_sort, apply_sort_asc_nulls_last,
        apply_sort_no_case, apply_string_filter,
    },
    location::{LocationFilter, LocationRepository},
    repository_error::RepositoryError,
};

use chrono::NaiveDate;
use diesel::{
    dsl::{IntoBoxed, count, sum},
    prelude::*,
};

#[derive(Debug, PartialEq, Clone, Default)]
pub struct StockLine {
    pub stock_line_row: StockLineRow,
    pub item_row: ItemRow,
    pub location_row: Option<LocationRow>,
    pub supplier_name_row: Option<NameRow>,
    pub item_variant_row: Option<ItemVariantRow>,
    pub vvm_status_row: Option<VVMStatusRow>,
    pub campaign_row: Option<CampaignRow>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum StockLineSortField {
    ExpiryDate,
    ManufactureDate,
    NumberOfPacks,
    ItemCode,
    ItemName,
    Batch,
    PackSize,
    SupplierName,
    LocationCode,
    CostPricePerPack,
    SellPricePerPack,
    VvmStatusThenExpiry,
    Campaign,
    OnHold,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Hash)]
pub struct StockLineFilter {
    pub id: Option<EqualFilter<String>>,
    pub item_code_or_name: Option<StringFilter>,
    pub code: Option<StringFilter>,
    pub name: Option<StringFilter>,
    pub search: Option<StringFilter>,
    pub item_id: Option<EqualFilter<String>>,
    pub location_id: Option<EqualFilter<String>>,
    pub vvm_status_id: Option<EqualFilter<String>>,
    pub is_available: Option<bool>,
    pub expiry_date: Option<DateFilter>,
    pub store_id: Option<EqualFilter<String>>,
    pub has_packs_in_store: Option<bool>,
    pub location: Option<LocationFilter>,
    pub master_list: Option<MasterListFilter>,
    pub is_active: Option<bool>,
    pub is_program_stock_line: Option<bool>,
    pub campaign_id: Option<EqualFilter<String>>,
    pub on_hold: Option<bool>,
    /// Expired = expiry date before `today` (a batch is usable to the end of its expiry day);
    /// a line with no expiry date is never expired
    pub is_expired: Option<(bool, /* today */ NaiveDate)>,
}

pub type StockLineSort = Sort<StockLineSortField>;

type StockLineJoin = (
    StockLineRow,
    ItemRow,
    Option<ItemVariantRow>,
    Option<LocationRow>,
    Option<NameRow>,
    Option<VVMStatusRow>,
    Option<CampaignRow>,
);

/// One item's share of a filtered stock-line list: the item and the totals of
/// its lines that match the filter (not of all its stock).
#[derive(Debug, PartialEq, Clone, Default)]
pub struct StockLineGroup {
    pub item_id: String,
    pub line_count: i64,
    pub total_number_of_packs: f64,
    pub available_number_of_packs: f64,
    /// Σ packs × pack size
    pub stock_on_hand: f64,
    /// Σ available packs × pack size
    pub available_stock_on_hand: f64,
    /// Σ packs × cost price per pack
    pub total_value: f64,
}

pub enum StockLineGroupSortField {
    ItemName,
    ItemCode,
    LineCount,
    NumberOfPacks,
    AvailableNumberOfPacks,
    StockOnHand,
    AvailableStockOnHand,
    TotalValue,
}

pub type StockLineGroupSort = Sort<StockLineGroupSortField>;

type StockLineGroupJoin = (
    String,
    i64,
    Option<f64>,
    Option<f64>,
    Option<f64>,
    Option<f64>,
    Option<f64>,
);

pub struct StockLineRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> StockLineRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        StockLineRepository { connection }
    }

    pub fn count(
        &self,
        filter: Option<StockLineFilter>,
        store_id: Option<String>,
    ) -> Result<i64, RepositoryError> {
        let query = Self::create_filtered_query(filter, store_id);

        Ok(query
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    pub fn query_by_filter(
        &self,
        filter: StockLineFilter,
        store_id: Option<String>,
    ) -> Result<Vec<StockLine>, RepositoryError> {
        self.query(Pagination::all(), Some(filter), None, store_id)
    }

    pub fn query(
        &self,
        pagination: Pagination,
        filter: Option<StockLineFilter>,
        sort: Option<StockLineSort>,
        store_id: Option<String>,
    ) -> Result<Vec<StockLine>, RepositoryError> {
        let mut query = Self::create_filtered_query(filter, store_id);

        if let Some(sort) = sort {
            match sort.key {
                StockLineSortField::NumberOfPacks => {
                    apply_sort!(query, sort, stock_line::total_number_of_packs);
                }
                StockLineSortField::ExpiryDate => {
                    // TODO: would prefer to have extra parameter on Sort.nulls_last
                    apply_sort_asc_nulls_last!(query, sort, stock_line::expiry_date);
                }
                StockLineSortField::ManufactureDate => {
                    apply_sort_asc_nulls_last!(query, sort, stock_line::manufacture_date);
                }
                StockLineSortField::ItemCode => {
                    apply_sort_no_case!(query, sort, item::code);
                }
                StockLineSortField::ItemName => {
                    apply_sort_no_case!(query, sort, item::name);
                }
                StockLineSortField::Batch => {
                    apply_sort_no_case!(query, sort, stock_line::batch);
                }
                StockLineSortField::PackSize => {
                    apply_sort!(query, sort, stock_line::pack_size);
                }
                StockLineSortField::SupplierName => {
                    apply_sort_no_case!(query, sort, name::name_);
                }
                StockLineSortField::LocationCode => {
                    apply_sort_no_case!(query, sort, location::code);
                }
                StockLineSortField::CostPricePerPack => {
                    apply_sort!(query, sort, stock_line::cost_price_per_pack);
                }
                StockLineSortField::SellPricePerPack => {
                    apply_sort!(query, sort, stock_line::sell_price_per_pack);
                }
                StockLineSortField::Campaign => {
                    apply_sort_no_case!(query, sort, campaign::name);
                }
                StockLineSortField::OnHold => {
                    apply_sort!(query, sort, stock_line::on_hold);
                }
                StockLineSortField::VvmStatusThenExpiry => {
                    // Complex sort, not using apply_sort
                    query = match sort.desc {
                        Some(true) => query
                            .order(vvm_status::priority.desc_nulls_first())
                            .then_order_by(stock_line::expiry_date.desc_nulls_first()),
                        _ => query
                            // VVM priority 1 should be before priority 2, then oldest expiry first
                            .order(vvm_status::priority.asc_nulls_last())
                            .then_order_by(stock_line::expiry_date.asc_nulls_last()),
                    };
                }
            }
        } else {
            query = query.order(stock_line::id.asc())
        }

        // Stable tiebreaker so paginated results don't shuffle or drop rows
        // when the primary sort column has ties.
        let final_query = query
            .then_order_by(stock_line::id.asc())
            .offset(pagination.offset as i64)
            .limit(pagination.limit as i64);

        // Debug diesel query
        // println!(
        //     "{}",
        //     diesel::debug_query::<DBType, _>(&final_query).to_string()
        // );

        let result = final_query.load::<StockLineJoin>(self.connection.lock().connection())?;

        Ok(result.into_iter().map(to_domain).collect())
    }

    /// Returns one row per item that has at least one stock_line matching the
    /// supplied filter (within `store_id`). The predicate is identical to what
    /// `query()` would return, so an item appears here iff at least one of its
    /// stock lines would appear in `query()` — parity between grouped and
    /// non-grouped views by construction.
    pub fn query_items_by_filter(
        &self,
        pagination: Pagination,
        filter: Option<StockLineFilter>,
        sort: Option<ItemSort>,
        store_id: Option<String>,
    ) -> Result<Vec<Item>, RepositoryError> {
        // The filtered stock_line query, projected down to `item.id`. Used as
        // a subquery against `item.id` in the outer items query — because
        // `WHERE item.id IN (...)` ignores duplicate values in the subquery
        // and the outer items table has each id exactly once, this implicitly
        // groups by item without needing a `GROUP BY` (which Diesel can't
        // type-check on top of the deeply-boxed wide join here).
        let item_id_subquery = Self::create_filtered_query(filter, store_id)
            .select(item::id)
            .distinct();

        let mut items_query = item::table
            .left_join(unit::table)
            .filter(item::id.eq_any(item_id_subquery))
            .into_boxed();

        if let Some(sort) = sort {
            match sort.key {
                ItemSortField::Name => {
                    apply_sort_no_case!(items_query, sort, item::name);
                }
                ItemSortField::Code => {
                    apply_sort_no_case!(items_query, sort, item::code);
                }
                ItemSortField::Type => {
                    apply_sort!(items_query, sort, item::type_);
                }
            }
        } else {
            items_query = items_query.order(item::name.asc());
        }

        // Stable tiebreaker, as above — item name ties are common (the same
        // item name across different codes), and the unsorted default orders
        // by name too, so neither branch is deterministic without this.
        let final_query = items_query
            .then_order_by(item::id.asc())
            .offset(pagination.offset as i64)
            .limit(pagination.limit as i64);

        let result =
            final_query.load::<(ItemRow, Option<UnitRow>)>(self.connection.lock().connection())?;

        Ok(result
            .into_iter()
            .map(|(item_row, unit_row)| Item { item_row, unit_row })
            .collect())
    }

    /// Count of distinct items that have at least one stock_line matching the
    /// supplied filter. Companion to `query_items_by_filter`.
    pub fn count_items_by_filter(
        &self,
        filter: Option<StockLineFilter>,
        store_id: Option<String>,
    ) -> Result<i64, RepositoryError> {
        // Same trick as `query_items_by_filter`: count `item` rows whose `id`
        // is in the filtered stock_line subquery. The items table has each id
        // exactly once, so `COUNT(*)` of the outer query is the count of
        // distinct items with matching stock without needing `GROUP BY`.
        let item_id_subquery = Self::create_filtered_query(filter, store_id).select(item::id);

        Ok(item::table
            .filter(item::id.eq_any(item_id_subquery))
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    /// The stock lines matching `filter`, grouped by item: one row per item
    /// with at least one matching line, carrying the totals of those lines.
    /// Paged and sorted by group, so a page never splits an item. Count with
    /// `count_items_by_filter`, which counts the same groups.
    pub fn query_groups(
        &self,
        pagination: Pagination,
        filter: Option<StockLineFilter>,
        sort: Option<StockLineGroupSort>,
        store_id: Option<String>,
    ) -> Result<Vec<StockLineGroup>, RepositoryError> {
        // The filtered query is a wide boxed join that Diesel can't GROUP BY,
        // so it only picks the line ids; the grouping runs over a narrow join
        // of just the lines and their item. The narrow join takes the store
        // too: without it Postgres reads every store's lines before the IN
        // narrows them, which on a central server is the whole table.
        let store_filter = filter.as_ref().and_then(|f| f.store_id.clone());
        let line_ids = Self::create_filtered_query(filter, store_id).select(stock_line::id);

        let packs = sum(stock_line::total_number_of_packs);
        let available_packs = sum(stock_line::available_number_of_packs);
        let stock_on_hand = sum(stock_line::total_number_of_packs * stock_line::pack_size);
        let available_stock_on_hand =
            sum(stock_line::available_number_of_packs * stock_line::pack_size);
        let total_value = sum(stock_line::total_number_of_packs * stock_line::cost_price_per_pack);

        let mut query = stock_line::table
            .inner_join(item::table)
            .filter(stock_line::id.eq_any(line_ids))
            .group_by((item::id, item::name, item::code))
            .select((
                item::id,
                count(stock_line::id),
                packs,
                available_packs,
                stock_on_hand,
                available_stock_on_hand,
                total_value,
            ))
            .into_boxed();
        apply_equal_filter!(query, store_filter, stock_line::store_id);

        match sort {
            Some(sort) => match sort.key {
                StockLineGroupSortField::ItemName => {
                    apply_sort_no_case!(query, sort, item::name);
                }
                StockLineGroupSortField::ItemCode => {
                    apply_sort_no_case!(query, sort, item::code);
                }
                StockLineGroupSortField::LineCount => {
                    apply_sort!(query, sort, count(stock_line::id));
                }
                StockLineGroupSortField::NumberOfPacks => {
                    apply_sort!(query, sort, packs);
                }
                StockLineGroupSortField::AvailableNumberOfPacks => {
                    apply_sort!(query, sort, available_packs);
                }
                StockLineGroupSortField::StockOnHand => {
                    apply_sort!(query, sort, stock_on_hand);
                }
                StockLineGroupSortField::AvailableStockOnHand => {
                    apply_sort!(query, sort, available_stock_on_hand);
                }
                StockLineGroupSortField::TotalValue => {
                    apply_sort!(query, sort, total_value);
                }
            },
            None => query = query.order(item::name.asc()),
        }

        // Stable tiebreaker, as in `query_items_by_filter`: totals and names
        // both tie.
        let result = query
            .then_order_by(item::id.asc())
            .offset(pagination.offset as i64)
            .limit(pagination.limit as i64)
            .load::<StockLineGroupJoin>(self.connection.lock().connection())?;

        Ok(result
            .into_iter()
            .map(
                |(
                    item_id,
                    line_count,
                    total_number_of_packs,
                    available_number_of_packs,
                    stock_on_hand,
                    available_stock_on_hand,
                    total_value,
                )| StockLineGroup {
                    item_id,
                    line_count,
                    total_number_of_packs: total_number_of_packs.unwrap_or_default(),
                    available_number_of_packs: available_number_of_packs.unwrap_or_default(),
                    stock_on_hand: stock_on_hand.unwrap_or_default(),
                    available_stock_on_hand: available_stock_on_hand.unwrap_or_default(),
                    total_value: total_value.unwrap_or_default(),
                },
            )
            .collect())
    }

    pub fn create_filtered_query(
        filter: Option<StockLineFilter>,
        query_store_id: Option<String>,
    ) -> BoxedStockLineQuery {
        let mut query = query().into_boxed();

        if let Some(f) = filter {
            let StockLineFilter {
                id,
                code,
                name,
                is_available,
                item_code_or_name,
                expiry_date,
                search,
                item_id,
                location_id,
                vvm_status_id,
                store_id,
                has_packs_in_store,
                location,
                master_list,
                is_active,
                is_program_stock_line,
                campaign_id,
                on_hold,
                is_expired,
            } = f;

            // OR filters must come first
            if search.is_some() || item_code_or_name.is_some() {
                let search_for_item = search.clone();
                apply_string_filter!(query, search, stock_line::batch);

                // Store id must be passed to filter
                if let Some(store_id) = &query_store_id
                    && (search_for_item.is_some() || item_code_or_name.is_some())
                {
                    let item_filter = ItemFilter {
                        code_or_name: search_for_item.or(item_code_or_name),
                        ..ItemFilter::new().is_active(true)
                    };
                    let item_query =
                        ItemRepository::create_filtered_query(store_id.clone(), Some(item_filter));

                    query = query.or_filter(item::id.eq_any(item_query.select(item::id)));
                }
            }

            apply_equal_filter!(query, id, stock_line::id);
            apply_string_filter!(query, code, item::code);
            apply_string_filter!(query, name, item::name);
            apply_equal_filter!(query, item_id, item::id);
            apply_equal_filter!(query, location_id, stock_line::location_id);
            apply_date_filter!(query, expiry_date, stock_line::expiry_date);
            apply_equal_filter!(query, store_id, stock_line::store_id);
            apply_equal_filter!(query, vvm_status_id, stock_line::vvm_status_id);
            apply_equal_filter!(query, campaign_id, stock_line::campaign_id);

            if let Some(is_active) = is_active {
                query = query.filter(item::is_active.eq(is_active));
            }

            if let Some(on_hold) = on_hold {
                query = query.filter(stock_line::on_hold.eq(on_hold));
            }

            if let Some((is_expired, today)) = is_expired {
                query = match is_expired {
                    true => query.filter(stock_line::expiry_date.lt(today)),
                    false => query.filter(
                        stock_line::expiry_date
                            .ge(today)
                            .or(stock_line::expiry_date.is_null()),
                    ),
                };
            }

            query = match has_packs_in_store {
                Some(true) => query.filter(stock_line::total_number_of_packs.gt(0.0)),
                Some(false) => query.filter(stock_line::total_number_of_packs.le(0.0)),
                None => query,
            };

            query = match is_available {
                Some(true) => query.filter(stock_line::available_number_of_packs.gt(0.0)),
                Some(false) => query.filter(stock_line::available_number_of_packs.le(0.0)),
                None => query,
            };

            if location.is_some() {
                let location_ids = LocationRepository::create_filtered_query(location)
                    .select(location::id.nullable());
                query = query.filter(stock_line::location_id.eq_any(location_ids));
            }

            if master_list.is_some() {
                let item_ids = MasterListLineRepository::create_filtered_query(
                    Some(MasterListLineFilter::new().master_list(master_list.unwrap())),
                    None,
                )
                .unwrap()
                .select(item::id);

                query = query.filter(item::id.eq_any(item_ids));
            }

            if is_program_stock_line.is_some() {
                query = query.filter(stock_line::program_id.is_not_null());
            }
        }

        query
    }
}

#[diesel::dsl::auto_type]
fn query() -> _ {
    stock_line::table
        .inner_join(item::table)
        .left_join(item_variant::table)
        .left_join(location::table)
        .left_join(name::table)
        .left_join(vvm_status::table)
        .left_join(campaign::table)
}

type BoxedStockLineQuery = IntoBoxed<'static, query, DBType>;

fn to_domain(
    (
        stock_line_row,
        item_row,
        item_variant_row,
        location_row,
        supplier_name_row,
        vvm_status_row,
        campaign_row,
    ): StockLineJoin,
) -> StockLine {
    StockLine {
        stock_line_row,
        item_row,
        location_row,
        supplier_name_row,
        item_variant_row,
        vvm_status_row,
        campaign_row,
    }
}

impl StockLineFilter {
    pub fn new() -> StockLineFilter {
        Self::default()
    }

    pub fn id(mut self, filter: EqualFilter<String>) -> Self {
        self.id = Some(filter);
        self
    }

    pub fn item_id(mut self, filter: EqualFilter<String>) -> Self {
        self.item_id = Some(filter);
        self
    }

    pub fn location_id(mut self, filter: EqualFilter<String>) -> Self {
        self.location_id = Some(filter);
        self
    }

    pub fn vvm_status_id(mut self, filter: EqualFilter<String>) -> Self {
        self.vvm_status_id = Some(filter);
        self
    }

    pub fn expiry_date(mut self, filter: DateFilter) -> Self {
        self.expiry_date = Some(filter);
        self
    }

    pub fn store_id(mut self, filter: EqualFilter<String>) -> Self {
        self.store_id = Some(filter);
        self
    }

    pub fn is_available(mut self, filter: bool) -> Self {
        self.is_available = Some(filter);
        self
    }

    pub fn has_packs_in_store(mut self, filter: bool) -> Self {
        self.has_packs_in_store = Some(filter);
        self
    }

    pub fn location(mut self, filter: LocationFilter) -> Self {
        self.location = Some(filter);
        self
    }

    pub fn master_list(mut self, filter: MasterListFilter) -> Self {
        self.master_list = Some(filter);
        self
    }

    pub fn is_program_stock_line(mut self, filter: bool) -> Self {
        self.is_program_stock_line = Some(filter);
        self
    }

    pub fn campaign_id(mut self, filter: EqualFilter<String>) -> Self {
        self.campaign_id = Some(filter);
        self
    }

    pub fn on_hold(mut self, filter: bool) -> Self {
        self.on_hold = Some(filter);
        self
    }

    pub fn is_expired(mut self, is_expired: bool, today: NaiveDate) -> Self {
        self.is_expired = Some((is_expired, today));
        self
    }
}

impl StockLine {
    pub fn location_name(&self) -> Option<&str> {
        self.location_row
            .as_ref()
            .map(|location_row| location_row.name.as_str())
    }

    pub fn available_quantity(&self) -> f64 {
        self.stock_line_row.available_number_of_packs * self.stock_line_row.pack_size
    }

    pub fn supplier_name(&self) -> Option<&str> {
        self.supplier_name_row
            .as_ref()
            .map(|name_row| name_row.name.as_str())
    }

    pub fn barcode(&self) -> Option<&str> {
        self.stock_line_row.barcode.as_deref()
    }
}

#[cfg(test)]
mod test {
    use chrono::NaiveDate;

    use crate::{
        ItemRow, Pagination, StockLine, StockLineFilter, StockLineGroup, StockLineGroupSort,
        StockLineGroupSortField, StockLineRepository, StockLineRow, StockLineSort,
        StockLineSortField,
        mock::MockDataInserts,
        mock::{MockData, mock_item_a, mock_item_b, mock_store_a},
        test_db,
    };

    fn from_row(stock_line_row: StockLineRow, item_row: ItemRow) -> StockLine {
        StockLine {
            stock_line_row,
            item_row,
            ..Default::default()
        }
    }

    #[actix_rt::test]
    async fn test_stock_line_sort() {
        // expiry one
        fn line1() -> StockLineRow {
            StockLineRow {
                id: "line1".to_string(),
                store_id: mock_store_a().id,
                item_id: mock_item_a().id,
                expiry_date: Some(NaiveDate::from_ymd_opt(2021, 1, 1).unwrap()),
                ..Default::default()
            }
        }
        // expiry two
        fn line2() -> StockLineRow {
            StockLineRow {
                id: "line2".to_string(),
                store_id: mock_store_a().id,
                item_id: mock_item_a().id,
                expiry_date: Some(NaiveDate::from_ymd_opt(2021, 2, 1).unwrap()),
                ..Default::default()
            }
        }
        // expiry one (expiry null)
        fn line3() -> StockLineRow {
            StockLineRow {
                id: "line3".to_string(),
                store_id: mock_store_a().id,
                item_id: mock_item_a().id,
                expiry_date: None,
                ..Default::default()
            }
        }

        let (_, connection, _, _) = test_db::setup_all_with_data(
            "test_repository_stock_line_sort",
            MockDataInserts::none().stores().items().names().units(),
            MockData {
                // make sure to insert in wrong order
                stock_lines: vec![line3(), line2(), line1()],
                ..Default::default()
            },
        )
        .await;

        let repo = StockLineRepository::new(&connection);
        // Asc by expiry date
        let sort = StockLineSort {
            key: StockLineSortField::ExpiryDate,
            desc: Some(false),
        };
        // Make sure NULLS are last
        assert_eq!(
            vec![
                from_row(line1(), mock_item_a()),
                from_row(line2(), mock_item_a()),
                from_row(line3(), mock_item_a())
            ],
            repo.query(Pagination::new(), None, Some(sort), Some(mock_store_a().id))
                .unwrap()
        );
        // Desc by expiry date
        let sort = StockLineSort {
            key: StockLineSortField::ExpiryDate,
            desc: Some(true),
        };
        // Make sure NULLS are first
        assert_eq!(
            vec![
                from_row(line3(), mock_item_a()),
                from_row(line2(), mock_item_a()),
                from_row(line1(), mock_item_a())
            ],
            repo.query(Pagination::new(), None, Some(sort), Some(mock_store_a().id))
                .unwrap()
        );
    }

    #[actix_rt::test]
    async fn test_stock_line_is_available() {
        // Stock not available
        fn line1() -> StockLineRow {
            StockLineRow {
                id: "line1".to_string(),
                store_id: mock_store_a().id,
                item_id: mock_item_a().id,
                expiry_date: Some(NaiveDate::from_ymd_opt(2021, 1, 1).unwrap()),
                available_number_of_packs: 0.0,
                ..Default::default()
            }
        }

        // Stock available
        fn line2() -> StockLineRow {
            StockLineRow {
                id: "line2".to_string(),
                store_id: mock_store_a().id,
                item_id: mock_item_a().id,
                expiry_date: Some(NaiveDate::from_ymd_opt(2021, 2, 1).unwrap()),
                available_number_of_packs: 1.0,
                ..Default::default()
            }
        }

        let (_, connection, _, _) = test_db::setup_all_with_data(
            "test_stock_line_is_available",
            MockDataInserts::none().stores().items().names().units(),
            MockData {
                stock_lines: vec![line1(), line2()],
                ..Default::default()
            },
        )
        .await;

        let repo = StockLineRepository::new(&connection);

        // Stock not available
        assert_eq!(
            vec![from_row(line1(), mock_item_a())],
            repo.query(
                Pagination::new(),
                Some(StockLineFilter::new().is_available(false)),
                None,
                Some(mock_store_a().id)
            )
            .unwrap()
        );

        // Stock available
        assert_eq!(
            vec![from_row(line2(), mock_item_a())],
            repo.query(
                Pagination::new(),
                Some(StockLineFilter::new().is_available(true)),
                None,
                Some(mock_store_a().id)
            )
            .unwrap()
        );
    }

    #[actix_rt::test]
    async fn test_stock_line_on_hold() {
        fn line_held() -> StockLineRow {
            StockLineRow {
                id: "line_held".to_string(),
                store_id: mock_store_a().id,
                item_id: mock_item_a().id,
                on_hold: true,
                ..Default::default()
            }
        }

        fn line_not_held() -> StockLineRow {
            StockLineRow {
                id: "line_not_held".to_string(),
                store_id: mock_store_a().id,
                item_id: mock_item_a().id,
                on_hold: false,
                ..Default::default()
            }
        }

        let (_, connection, _, _) = test_db::setup_all_with_data(
            "test_stock_line_on_hold",
            MockDataInserts::none().stores().items().names().units(),
            MockData {
                stock_lines: vec![line_held(), line_not_held()],
                ..Default::default()
            },
        )
        .await;

        let repo = StockLineRepository::new(&connection);

        // Filter
        assert_eq!(
            vec![from_row(line_held(), mock_item_a())],
            repo.query(
                Pagination::new(),
                Some(StockLineFilter::new().on_hold(true)),
                None,
                Some(mock_store_a().id)
            )
            .unwrap()
        );
        assert_eq!(
            vec![from_row(line_not_held(), mock_item_a())],
            repo.query(
                Pagination::new(),
                Some(StockLineFilter::new().on_hold(false)),
                None,
                Some(mock_store_a().id)
            )
            .unwrap()
        );

        // Sort desc puts held lines first
        let sort = StockLineSort {
            key: StockLineSortField::OnHold,
            desc: Some(true),
        };
        assert_eq!(
            vec![
                from_row(line_held(), mock_item_a()),
                from_row(line_not_held(), mock_item_a())
            ],
            repo.query(Pagination::new(), None, Some(sort), Some(mock_store_a().id))
                .unwrap()
        );
        // Sort asc puts them last
        let sort = StockLineSort {
            key: StockLineSortField::OnHold,
            desc: Some(false),
        };
        assert_eq!(
            vec![
                from_row(line_not_held(), mock_item_a()),
                from_row(line_held(), mock_item_a())
            ],
            repo.query(Pagination::new(), None, Some(sort), Some(mock_store_a().id))
                .unwrap()
        );
    }

    #[actix_rt::test]
    async fn test_stock_line_is_expired() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 4).unwrap();
        fn line(id: &str, expiry_date: Option<NaiveDate>) -> StockLineRow {
            StockLineRow {
                id: id.to_string(),
                store_id: mock_store_a().id,
                item_id: mock_item_a().id,
                expiry_date,
                ..Default::default()
            }
        }
        let expired_yesterday = line("expired_yesterday", today.pred_opt());
        let expires_today = line("expires_today", Some(today));
        let expires_tomorrow = line("expires_tomorrow", today.succ_opt());
        let no_expiry = line("no_expiry", None);

        let (_, connection, _, _) = test_db::setup_all_with_data(
            "test_stock_line_is_expired",
            MockDataInserts::none().stores().items().names().units(),
            MockData {
                stock_lines: vec![
                    expired_yesterday.clone(),
                    expires_today.clone(),
                    expires_tomorrow.clone(),
                    no_expiry.clone(),
                ],
                ..Default::default()
            },
        )
        .await;

        let repo = StockLineRepository::new(&connection);
        let ids = |is_expired: bool| {
            let mut ids: Vec<String> = repo
                .query_by_filter(StockLineFilter::new().is_expired(is_expired, today), None)
                .unwrap()
                .into_iter()
                .map(|l| l.stock_line_row.id)
                .collect();
            ids.sort();
            ids
        };

        // Stock expiring today is still usable, so not expired, matching the dashboard
        assert_eq!(ids(true), vec![expired_yesterday.id]);
        // Stock with no expiry date is never expired
        assert_eq!(
            ids(false),
            vec![expires_today.id, expires_tomorrow.id, no_expiry.id]
        );
    }

    /// Regression test for issue #11429: items with `total > 0, available = 0`
    /// (fully reserved by an unfinalised outbound) must still appear in the
    /// grouped stock view. Verifies that `query_items_by_filter` uses the same
    /// predicate as the non-grouped `query` (parity by construction).
    #[actix_rt::test]
    async fn test_stock_line_query_items_by_filter() {
        // item_a: two stock lines — one with total=1/available=0 (reserved),
        //         one with total=2/available=2 (free). Should appear once.
        fn line_a_reserved() -> StockLineRow {
            StockLineRow {
                id: "line_a_reserved".to_string(),
                store_id: mock_store_a().id,
                item_id: mock_item_a().id,
                pack_size: 1.0,
                total_number_of_packs: 1.0,
                available_number_of_packs: 0.0,
                ..Default::default()
            }
        }
        fn line_a_free() -> StockLineRow {
            StockLineRow {
                id: "line_a_free".to_string(),
                store_id: mock_store_a().id,
                item_id: mock_item_a().id,
                pack_size: 1.0,
                total_number_of_packs: 2.0,
                available_number_of_packs: 2.0,
                ..Default::default()
            }
        }
        // item_b: a single stock line that is fully reserved. The original
        // bug: this item would not show up in the grouped view because the
        // legacy filter checked available_stock_on_hand > 0.
        fn line_b_reserved() -> StockLineRow {
            StockLineRow {
                id: "line_b_reserved".to_string(),
                store_id: mock_store_a().id,
                item_id: mock_item_b().id,
                pack_size: 1.0,
                total_number_of_packs: 1.0,
                available_number_of_packs: 0.0,
                ..Default::default()
            }
        }

        let (_, connection, _, _) = test_db::setup_all_with_data(
            "test_stock_line_query_items_by_filter",
            MockDataInserts::none().stores().items().names().units(),
            MockData {
                stock_lines: vec![line_a_reserved(), line_a_free(), line_b_reserved()],
                ..Default::default()
            },
        )
        .await;

        let repo = StockLineRepository::new(&connection);

        // has_packs_in_store(true) → both items appear (both have stock lines
        // with total_number_of_packs > 0). One row per item.
        let result = repo
            .query_items_by_filter(
                Pagination::new(),
                Some(StockLineFilter::new().has_packs_in_store(true)),
                None,
                Some(mock_store_a().id),
            )
            .unwrap();
        let item_ids: Vec<String> = result.iter().map(|i| i.item_row.id.clone()).collect();
        assert_eq!(item_ids.len(), 2);
        assert!(item_ids.contains(&mock_item_a().id));
        assert!(item_ids.contains(&mock_item_b().id));

        // Count matches.
        let count = repo
            .count_items_by_filter(
                Some(StockLineFilter::new().has_packs_in_store(true)),
                Some(mock_store_a().id),
            )
            .unwrap();
        assert_eq!(count, 2);

        // is_available(true) → only item_a (it has a free stock line).
        // item_b has only the reserved line, so it must be excluded.
        let result = repo
            .query_items_by_filter(
                Pagination::new(),
                Some(StockLineFilter::new().is_available(true)),
                None,
                Some(mock_store_a().id),
            )
            .unwrap();
        let item_ids: Vec<String> = result.iter().map(|i| i.item_row.id.clone()).collect();
        assert_eq!(item_ids, vec![mock_item_a().id]);
    }

    /// Groups carry the totals of the lines that MATCH the filter, not of all
    /// the item's stock; they sort by those totals; and they page by group.
    #[actix_rt::test]
    async fn test_stock_line_query_groups() {
        fn line(
            id: &str,
            item_id: String,
            packs: f64,
            available: f64,
            pack_size: f64,
            cost: f64,
            expiry: NaiveDate,
        ) -> StockLineRow {
            StockLineRow {
                id: id.to_string(),
                store_id: mock_store_a().id,
                item_id,
                pack_size,
                total_number_of_packs: packs,
                available_number_of_packs: available,
                cost_price_per_pack: cost,
                expiry_date: Some(expiry),
                ..Default::default()
            }
        }
        let today = NaiveDate::from_ymd_opt(2025, 1, 1).unwrap();
        let expired = NaiveDate::from_ymd_opt(2020, 1, 1).unwrap();
        let in_date = NaiveDate::from_ymd_opt(2030, 1, 1).unwrap();

        let (_, connection, _, _) = test_db::setup_all_with_data(
            "test_stock_line_query_groups",
            MockDataInserts::none().stores().items().names().units(),
            MockData {
                stock_lines: vec![
                    line("a_expired", mock_item_a().id, 2.0, 2.0, 10.0, 5.0, expired),
                    line("a_in_date", mock_item_a().id, 3.0, 1.0, 10.0, 4.0, in_date),
                    line(
                        "b_in_date",
                        mock_item_b().id,
                        1.0,
                        1.0,
                        100.0,
                        50.0,
                        in_date,
                    ),
                    // No packs on hand: filtered out by has_packs_in_store
                    line("b_empty", mock_item_b().id, 0.0, 0.0, 100.0, 50.0, in_date),
                ],
                ..Default::default()
            },
        )
        .await;

        let repo = StockLineRepository::new(&connection);
        let store = Some(mock_store_a().id);
        let on_hand = || StockLineFilter::new().has_packs_in_store(true);
        let groups =
            |filter: StockLineFilter, sort: Option<StockLineGroupSort>, pagination: Pagination| {
                repo.query_groups(pagination, Some(filter), sort, store.clone())
                    .unwrap()
            };
        let item_ids =
            |groups: Vec<StockLineGroup>| groups.into_iter().map(|g| g.item_id).collect::<Vec<_>>();

        // Default order is by item name; totals span the item's matching lines
        assert_eq!(
            groups(on_hand(), None, Pagination::new()),
            vec![
                StockLineGroup {
                    item_id: mock_item_a().id,
                    line_count: 2,
                    total_number_of_packs: 5.0,
                    available_number_of_packs: 3.0,
                    stock_on_hand: 50.0,
                    available_stock_on_hand: 30.0,
                    total_value: 2.0 * 5.0 + 3.0 * 4.0,
                },
                StockLineGroup {
                    item_id: mock_item_b().id,
                    line_count: 1,
                    total_number_of_packs: 1.0,
                    available_number_of_packs: 1.0,
                    stock_on_hand: 100.0,
                    available_stock_on_hand: 100.0,
                    total_value: 50.0,
                },
            ]
        );

        // A line-level filter narrows the totals, not just the items
        let in_date_groups = groups(on_hand().is_expired(false, today), None, Pagination::new());
        assert_eq!(in_date_groups[0].item_id, mock_item_a().id);
        assert_eq!(in_date_groups[0].line_count, 1);
        assert_eq!(in_date_groups[0].total_number_of_packs, 3.0);
        assert_eq!(in_date_groups[0].total_value, 12.0);

        // An item with no matching line has no group, and isn't counted
        assert_eq!(
            item_ids(groups(
                on_hand().is_expired(true, today),
                None,
                Pagination::new()
            )),
            vec![mock_item_a().id]
        );
        assert_eq!(
            repo.count_items_by_filter(Some(on_hand().is_expired(true, today)), store.clone())
                .unwrap(),
            1
        );

        // Groups sort by their totals
        let order = |key: StockLineGroupSortField, desc: bool| {
            item_ids(groups(
                on_hand(),
                Some(StockLineGroupSort {
                    key,
                    desc: Some(desc),
                }),
                Pagination::new(),
            ))
        };
        let a_then_b = vec![mock_item_a().id, mock_item_b().id];
        let b_then_a = vec![mock_item_b().id, mock_item_a().id];
        assert_eq!(order(StockLineGroupSortField::TotalValue, true), b_then_a);
        assert_eq!(order(StockLineGroupSortField::StockOnHand, false), a_then_b);
        assert_eq!(order(StockLineGroupSortField::LineCount, true), a_then_b);
        assert_eq!(
            order(StockLineGroupSortField::NumberOfPacks, true),
            a_then_b
        );
        assert_eq!(order(StockLineGroupSortField::ItemCode, true), b_then_a);

        // Pages count groups, not lines
        assert_eq!(
            item_ids(groups(
                on_hand(),
                None,
                Pagination {
                    offset: 1,
                    limit: 1,
                }
            )),
            vec![mock_item_b().id]
        );
    }
}
