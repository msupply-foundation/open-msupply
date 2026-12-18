pub mod groups;
pub mod mutations;
use async_graphql::*;
use chrono::{DateTime, NaiveDate, Utc};
use graphql_core::loader::StockLineGroupScope;
use graphql_core::{
    ContextExt,
    generic_filters::{DateFilterInput, EqualFilterStringInput, StringFilterInput},
    pagination::PaginationInput,
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use graphql_general::{ItemSortInput, ItemsResponse};
use graphql_types::types::*;
use groups::{StockLineGroupConnector, StockLineGroupSortInput, StockLineGroupsResponse};
use repository::{
    DateFilter, EqualFilter, PaginationOption, StockLineFilter, StockLineSort, StockLineSortField,
    StringFilter, location::LocationFilter,
};
use service::auth::{Resource, ResourceAccessRequest};
use util::timezone::offset_to_timezone;

#[derive(Default, Clone)]
pub struct StockLineQueries;

#[derive(Enum, Copy, Clone, PartialEq, Eq)]
#[graphql(rename_items = "camelCase")]
#[graphql(remote = "repository::db_diesel::stock_line::StockLineSortField")]
pub enum StockLineSortFieldInput {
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
#[derive(InputObject)]
pub struct StockLineSortInput {
    /// Sort query result by `key`
    key: StockLineSortFieldInput,
    /// Sort query result is sorted descending or ascending (if not provided the default is
    /// ascending)
    desc: Option<bool>,
}

#[derive(InputObject, Clone)]
pub struct StockLineFilterInput {
    pub expiry_date: Option<DateFilterInput>,
    pub id: Option<EqualFilterStringInput>,
    pub code: Option<StringFilterInput>,
    pub name: Option<StringFilterInput>,
    pub is_available: Option<bool>,
    pub item_code_or_name: Option<StringFilterInput>,
    pub search: Option<StringFilterInput>,
    pub item_id: Option<EqualFilterStringInput>,
    pub location_id: Option<EqualFilterStringInput>,
    pub vvm_status_id: Option<EqualFilterStringInput>,
    pub store_id: Option<EqualFilterStringInput>,
    pub has_packs_in_store: Option<bool>,
    pub location: Option<LocationFilterInput>,
    pub master_list: Option<MasterListFilterInput>,
    pub is_active: Option<bool>,
    pub is_program_stock_line: Option<bool>,
    pub campaign_id: Option<EqualFilterStringInput>,
    pub on_hold: Option<bool>,
    /// true: expiry date before today. false: expiry date today or later, or no expiry date.
    /// Today is in the query's `timezoneOffset`, or the server's timezone without one
    pub is_expired: Option<bool>,
}

impl StockLineFilterInput {
    /// `today` is the day `is_expired` compares expiry dates with
    pub fn to_domain(self, today: NaiveDate) -> StockLineFilter {
        StockLineFilter {
            expiry_date: self.expiry_date.map(DateFilter::from),
            id: self.id.map(EqualFilter::from),
            code: self.code.map(StringFilter::from),
            name: self.name.map(StringFilter::from),
            is_available: self.is_available,
            item_code_or_name: self.item_code_or_name.map(StringFilterInput::into),
            search: self.search.map(StringFilterInput::into),
            item_id: self.item_id.map(EqualFilter::from),
            location_id: self.location_id.map(EqualFilter::from),
            store_id: None,
            vvm_status_id: self.vvm_status_id.map(EqualFilter::from),
            has_packs_in_store: self.has_packs_in_store,
            location: self.location.map(LocationFilter::from),
            master_list: self.master_list.map(|f| f.to_domain()),
            is_active: self.is_active,
            is_program_stock_line: self.is_program_stock_line,
            campaign_id: self.campaign_id.map(EqualFilter::from),
            on_hold: self.on_hold,
            is_expired: self.is_expired.map(|is_expired| (is_expired, today)),
        }
    }
}

/// Today in the given offset (hours), or in the server's local timezone when there is none
fn today_in(timezone_offset: Option<i32>) -> Result<NaiveDate> {
    let timezone_offset = offset_to_timezone(&timezone_offset).ok_or(
        StandardGraphqlError::BadUserInput("Invalid timezone offset".to_string()),
    )?;
    Ok(Utc::now().with_timezone(&timezone_offset).date_naive())
}

impl StockLineSortInput {
    pub fn to_domain(self) -> StockLineSort {
        StockLineSort {
            key: StockLineSortField::from(self.key),
            desc: self.desc,
        }
    }
}

#[Object]
impl StockLineQueries {
    /// Query for "stock_line" entries
    pub async fn stock_lines(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        #[graphql(desc = "Pagination option (first and offset)")] page: Option<PaginationInput>,
        #[graphql(desc = "Filter option")] filter: Option<StockLineFilterInput>,
        #[graphql(desc = "Sort options (only first sort input is evaluated for this endpoint)")]
        sort: Option<Vec<StockLineSortInput>>,
        #[graphql(desc = "Timezone offset")] timezone_offset: Option<i32>,
    ) -> Result<StockLinesResponse> {
        let user = validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource: Resource::QueryStockLine,
                store_id: Some(store_id.clone()),
                require_central_standalone: false,
            },
        )?;

        let service_provider = ctx.service_provider();
        let service_context = service_provider.context(store_id.clone(), user.user_id)?;

        let today = today_in(timezone_offset)?;
        // always filter by store_id
        let filter = filter
            .map(|f| f.to_domain(today))
            .unwrap_or_default()
            .store_id(EqualFilter::equal_to(store_id.to_string()));

        let stock_lines = service_provider
            .stock_line_service
            .get_stock_lines(
                &service_context,
                page.map(PaginationOption::from),
                Some(filter),
                // Currently only one sort option is supported, use the first from the list.
                sort.and_then(|mut sort_list| sort_list.pop())
                    .map(|sort| sort.to_domain()),
                Some(store_id),
            )
            .map_err(StandardGraphqlError::from_list_error)?;

        Ok(StockLinesResponse::Response(
            StockLineConnector::from_domain(stock_lines),
        ))
    }

    /// The stock lines matching `filter`, grouped by item: one group per item
    /// with at least one matching line, carrying the totals of those lines and
    /// (in `lines`) the lines themselves. Paged and sorted by group, so a page
    /// never splits an item and groups can be sorted by their totals.
    /// `totalCount` counts groups.
    pub async fn stock_line_groups(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        #[graphql(desc = "Pagination option (first and offset), counted in groups")] page: Option<
            PaginationInput,
        >,
        #[graphql(desc = "Stock-line filter (same shape as the `stockLines` query)")]
        filter: Option<StockLineFilterInput>,
        #[graphql(desc = "Group sort (only first sort input is evaluated)")] sort: Option<
            Vec<StockLineGroupSortInput>,
        >,
        #[graphql(desc = "Timezone offset")] timezone_offset: Option<i32>,
    ) -> Result<StockLineGroupsResponse> {
        let user = validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource: Resource::QueryStockLine,
                store_id: Some(store_id.clone()),
                require_central_standalone: false,
            },
        )?;

        let service_provider = ctx.service_provider();
        let service_context = service_provider.context(store_id.clone(), user.user_id)?;

        let today = today_in(timezone_offset)?;
        // always filter by store_id (mirrors the `stock_lines` query)
        let filter = filter
            .map(|f| f.to_domain(today))
            .unwrap_or_default()
            .store_id(EqualFilter::equal_to(store_id.to_string()));

        let groups = service_provider
            .stock_line_service
            .get_stock_line_groups(
                &service_context,
                page.map(PaginationOption::from),
                Some(filter.clone()),
                sort.and_then(|mut sort_list| sort_list.pop())
                    .map(|sort| sort.to_domain()),
                Some(store_id.clone()),
            )
            .map_err(StandardGraphqlError::from_list_error)?;

        // The groups' `lines` are the lines matching this same filter
        let scope = StockLineGroupScope { store_id, filter };

        Ok(StockLineGroupsResponse::Response(
            StockLineGroupConnector::from_domain(groups, scope),
        ))
    }

    /// Query for items that have at least one stock_line matching `filter`
    /// in `store_id`, sorted/paginated by item attributes. Companion to
    /// `stockLines`: same filter shape, but the result is one row per item
    /// (suitable for an aggregated/grouped stock view). Because the predicate
    /// is identical to what `stockLines` uses, an item appears here iff at
    /// least one of its stock lines would appear in `stockLines`.
    pub async fn items_by_stock_line_filter(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        #[graphql(desc = "Pagination option (first and offset)")] page: Option<PaginationInput>,
        #[graphql(desc = "Stock-line filter (same shape as the `stockLines` query)")]
        filter: Option<StockLineFilterInput>,
        #[graphql(desc = "Item-level sort (only first sort input is evaluated)")] sort: Option<
            Vec<ItemSortInput>,
        >,
        #[graphql(desc = "Timezone offset")] timezone_offset: Option<i32>,
    ) -> Result<ItemsResponse> {
        let user = validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource: Resource::QueryStockLine,
                store_id: Some(store_id.clone()),
                require_central_standalone: false,
            },
        )?;

        let service_provider = ctx.service_provider();
        let service_context = service_provider.context(store_id.clone(), user.user_id)?;

        let today = today_in(timezone_offset)?;
        // always filter by store_id (mirrors the `stock_lines` query)
        let filter = filter
            .map(|f| f.to_domain(today))
            .unwrap_or_default()
            .store_id(EqualFilter::equal_to(store_id.to_string()));

        let items = service_provider
            .stock_line_service
            .get_items_by_stock_line_filter(
                &service_context,
                page.map(PaginationOption::from),
                Some(filter),
                sort.and_then(|mut sort_list| sort_list.pop())
                    .map(|sort| sort.to_domain()),
                Some(store_id),
            )
            .map_err(StandardGraphqlError::from_list_error)?;

        Ok(ItemsResponse::Response(ItemConnector::from_domain(items)))
    }

    /// Query for "historical_stock_line" entries
    pub async fn historical_stock_lines(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        item_id: String,
        datetime: Option<DateTime<Utc>>,
    ) -> Result<StockLinesResponse> {
        let user = validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource: Resource::QueryStockLine,
                store_id: Some(store_id.clone()),
                require_central_standalone: false,
            },
        )?;

        let service_provider = ctx.service_provider();
        let service_context = service_provider.context(store_id.clone(), user.user_id)?;

        let stock_lines = match datetime {
            None => service_provider
                .stock_line_service
                .get_stock_lines(
                    &service_context,
                    None,
                    Some(StockLineFilter {
                        item_id: Some(EqualFilter::equal_to(item_id.to_string())),
                        store_id: Some(EqualFilter::equal_to(store_id.to_string())),
                        is_available: Some(true),
                        ..Default::default()
                    }),
                    None,
                    Some(store_id),
                )
                .map_err(StandardGraphqlError::from_list_error)?,
            Some(datetime) => service_provider
                .stock_line_service
                .get_historical_stock_lines(
                    &service_context,
                    store_id,
                    item_id,
                    datetime.naive_utc(),
                    // Include lines that are empty *now* but had stock at the
                    // historical datetime — callers like the backdated
                    // inventory adjustment modal need to display historical
                    // availability for a specific line.
                    true,
                )
                .map_err(StandardGraphqlError::from_list_error)?,
        };

        Ok(StockLinesResponse::Response(
            StockLineConnector::from_domain(stock_lines),
        ))
    }
}

#[derive(Default, Clone)]
pub struct StockLineMutations;

#[Object]
impl StockLineMutations {
    async fn insert_stock_line(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: mutations::InsertInput,
    ) -> Result<mutations::InsertResponse> {
        mutations::insert(ctx, &store_id, input)
    }

    async fn update_stock_line(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: mutations::UpdateInput,
    ) -> Result<mutations::UpdateResponse> {
        mutations::update(ctx, &store_id, input)
    }
}
