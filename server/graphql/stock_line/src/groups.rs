//! Stock lines grouped by item (`stockLineGroups`). The pattern for a grouped
//! list: the groups query takes the same filter as the flat list, pages and
//! sorts by group (a page never splits a group, and a group can be sorted by
//! its totals), and each group's `lines` are the lines of that group that match
//! the filter. A client that wants the groups' lines up front selects `lines`,
//! which StockLinesInGroupLoader answers for the whole page in one query; one
//! that loads them when a group is opened leaves it out and asks the flat
//! `stockLines` for that item.
use std::sync::Arc;

use async_graphql::dataloader::DataLoader;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    loader::{
        ItemLoader, StockLineGroupScope, StockLinesInGroupLoader, StockLinesInGroupLoaderInput,
    },
    standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::{ItemNode, StockLineConnector};
use repository::{StockLineGroup, StockLineGroupSort, StockLineGroupSortField};
use service::{ListResult, usize_to_u32};

use crate::StockLineSortInput;

#[derive(Enum, Copy, Clone, PartialEq, Eq)]
#[graphql(rename_items = "camelCase")]
#[graphql(remote = "repository::db_diesel::stock_line::StockLineGroupSortField")]
pub enum StockLineGroupSortFieldInput {
    ItemName,
    ItemCode,
    LineCount,
    NumberOfPacks,
    AvailableNumberOfPacks,
    StockOnHand,
    AvailableStockOnHand,
    TotalValue,
}

#[derive(InputObject)]
pub struct StockLineGroupSortInput {
    /// Sort query result by `key`
    key: StockLineGroupSortFieldInput,
    /// Sort query result is sorted descending or ascending (if not provided the default is
    /// ascending)
    desc: Option<bool>,
}

impl StockLineGroupSortInput {
    pub fn to_domain(self) -> StockLineGroupSort {
        StockLineGroupSort {
            key: StockLineGroupSortField::from(self.key),
            desc: self.desc,
        }
    }
}

#[derive(Union)]
pub enum StockLineGroupsResponse {
    Response(StockLineGroupConnector),
}

#[derive(SimpleObject)]
pub struct StockLineGroupConnector {
    /// The number of groups (items), not lines
    total_count: u32,
    nodes: Vec<StockLineGroupNode>,
}

impl StockLineGroupConnector {
    /// `scope` is what the groups were built from; every node shares it, so
    /// their `lines` batch into one load.
    pub fn from_domain(groups: ListResult<StockLineGroup>, scope: StockLineGroupScope) -> Self {
        let scope = Arc::new(scope);
        StockLineGroupConnector {
            total_count: groups.count,
            nodes: groups
                .rows
                .into_iter()
                .map(|group| StockLineGroupNode {
                    group,
                    scope: scope.clone(),
                })
                .collect(),
        }
    }
}

/// One item's group: the item, the totals of its lines that match the query's
/// filter, and those lines.
pub struct StockLineGroupNode {
    group: StockLineGroup,
    scope: Arc<StockLineGroupScope>,
}

#[Object]
impl StockLineGroupNode {
    pub async fn item_id(&self) -> &str {
        &self.group.item_id
    }

    pub async fn item(&self, ctx: &Context<'_>) -> Result<ItemNode> {
        let loader = ctx.get_loader::<DataLoader<ItemLoader>>();
        let item_option = loader.load_one(self.group.item_id.clone()).await?;

        item_option.map(ItemNode::from_domain).ok_or(
            StandardGraphqlError::InternalError(format!(
                "Cannot find item ({}) of stock line group",
                &self.group.item_id
            ))
            .extend(),
        )
    }

    /// The number of the item's lines that match the filter
    pub async fn line_count(&self) -> u32 {
        usize_to_u32(self.group.line_count as usize)
    }

    pub async fn total_number_of_packs(&self) -> f64 {
        self.group.total_number_of_packs
    }

    pub async fn available_number_of_packs(&self) -> f64 {
        self.group.available_number_of_packs
    }

    /// Σ packs × pack size of the matching lines
    pub async fn stock_on_hand(&self) -> f64 {
        self.group.stock_on_hand
    }

    /// Σ available packs × pack size of the matching lines
    pub async fn available_stock_on_hand(&self) -> f64 {
        self.group.available_stock_on_hand
    }

    /// Σ packs × cost price per pack of the matching lines
    pub async fn total_value(&self) -> f64 {
        self.group.total_value
    }

    /// The item's lines that match the query's filter. Every group on the page
    /// is answered by one query.
    pub async fn lines(
        &self,
        ctx: &Context<'_>,
        #[graphql(desc = "Sort options (only first sort input is evaluated for this endpoint)")]
        sort: Option<Vec<StockLineSortInput>>,
    ) -> Result<StockLineConnector> {
        let loader = ctx.get_loader::<DataLoader<StockLinesInGroupLoader>>();
        let lines = loader
            .load_one(StockLinesInGroupLoaderInput {
                item_id: self.group.item_id.clone(),
                scope: self.scope.clone(),
                sort: sort
                    .and_then(|mut sort_list| sort_list.pop())
                    .map(StockLineSortInput::to_domain),
            })
            .await?;

        Ok(StockLineConnector::from_vec(lines.unwrap_or_default()))
    }
}

#[cfg(test)]
mod test {
    use async_graphql::EmptyMutation;
    use chrono::{Duration, Utc};
    use graphql_core::{assert_graphql_query, test_helpers::setup_graphql_test_with_data};
    use repository::{
        StockLineRow,
        mock::{MockData, MockDataInserts, mock_item_a, mock_item_b, mock_store_a, mock_store_b},
    };
    use serde_json::json;

    use crate::StockLineQueries;

    fn line(id: &str, item_id: String, cost: f64, expires_in_days: i64) -> StockLineRow {
        StockLineRow {
            id: id.to_string(),
            item_id,
            store_id: mock_store_a().id,
            pack_size: 1.0,
            total_number_of_packs: 1.0,
            available_number_of_packs: 1.0,
            cost_price_per_pack: cost,
            expiry_date: Some(Utc::now().date_naive() + Duration::days(expires_in_days)),
            ..Default::default()
        }
    }

    // A group's totals and its `lines` both answer to the query's filter: an
    // expired line, or another store's, is left out of both. Groups sort by
    // their totals, and `lines` takes its own sort.
    #[actix_rt::test]
    async fn test_graphql_stock_line_groups() {
        let (_, _, _, settings) = setup_graphql_test_with_data(
            StockLineQueries,
            EmptyMutation,
            "test_graphql_stock_line_groups",
            MockDataInserts::none().items().stores().names().units(),
            MockData {
                stock_lines: vec![
                    line("a_expired", mock_item_a().id, 1000.0, -1),
                    line("a_later", mock_item_a().id, 10.0, 10),
                    line("a_sooner", mock_item_a().id, 20.0, 5),
                    line("b", mock_item_b().id, 100.0, 20),
                    // Another store's stock: never in store_a's groups
                    StockLineRow {
                        store_id: mock_store_b().id,
                        ..line("a_other_store", mock_item_a().id, 5000.0, 10)
                    },
                ],
                ..Default::default()
            },
        )
        .await;

        // timezoneOffset 0 keeps "today" the same UTC day the lines are dated from
        let query = r#"
        query {
          stockLineGroups(
            storeId: \"store_a\"
            timezoneOffset: 0
            filter: { isExpired: false }
            sort: [{ key: totalValue, desc: true }]
          ) {
            ... on StockLineGroupConnector {
              totalCount
              nodes {
                itemId
                lineCount
                totalValue
                lines(sort: [{ key: expiryDate }]) {
                  nodes { id }
                }
              }
            }
          }
        }
        "#;

        let expected = json!({
            "stockLineGroups": {
                "totalCount": 2,
                "nodes": [
                    {
                        "itemId": mock_item_b().id,
                        "lineCount": 1,
                        "totalValue": 100.0,
                        "lines": { "nodes": [{ "id": "b" }] }
                    },
                    {
                        "itemId": mock_item_a().id,
                        "lineCount": 2,
                        "totalValue": 30.0,
                        "lines": { "nodes": [{ "id": "a_sooner" }, { "id": "a_later" }] }
                    }
                ]
            }
        });
        assert_graphql_query!(&settings, query, &None, &expected, None);

        // A page counts groups: the second page is the second item, whole
        let query = r#"
        query {
          stockLineGroups(
            storeId: \"store_a\"
            timezoneOffset: 0
            filter: { isExpired: false }
            page: { first: 1, offset: 1 }
          ) {
            ... on StockLineGroupConnector {
              totalCount
              nodes {
                itemId
                lines { totalCount }
              }
            }
          }
        }
        "#;

        let expected = json!({
            "stockLineGroups": {
                "totalCount": 2,
                "nodes": [{ "itemId": mock_item_b().id, "lines": { "totalCount": 1 } }]
            }
        });
        assert_graphql_query!(&settings, query, &None, &expected, None);
    }
}
