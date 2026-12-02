use async_graphql::{dataloader::DataLoader, *};
use graphql_core::{ContextExt, loader::ItemLoader, standard_graphql_error::StandardGraphqlError};
use graphql_types::types::ItemNode;
use service::tender_line::{TenderLineDetail, TenderLineQuantityInput as ServiceQuantityInput};

/// A line's quantity as entered. A line is saved with no quantity, a pack size only, a pack
/// size and a whole number of packs (the total is worked out from them), or a total quantity
/// only. Any other combination is rejected.
#[derive(InputObject, Clone, Copy, Default)]
pub struct TenderLineQuantityInput {
    pub pack_size: Option<f64>,
    /// A whole number greater than zero
    pub number_of_packs: Option<f64>,
    /// In the item's unit. Given with a pack size and number of packs, it must equal their
    /// product
    pub total_quantity: Option<f64>,
}

impl TenderLineQuantityInput {
    pub fn to_domain(self) -> ServiceQuantityInput {
        let TenderLineQuantityInput {
            pack_size,
            number_of_packs,
            total_quantity,
        } = self;
        ServiceQuantityInput {
            pack_size,
            number_of_packs,
            total_quantity,
        }
    }
}

/// Why a quantity can't be saved
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "service::tender_line::TenderLineQuantityError")]
pub enum TenderLineQuantityProblem {
    PackSizeNotPositive,
    NumberOfPacksNotPositive,
    NumberOfPacksNotWhole,
    NumberOfPacksTooLarge,
    TotalQuantityNotPositive,
    /// A line with no pack size has no number of packs
    NumberOfPacksWithoutPackSize,
    /// A line with a pack size and a total has a number of packs too
    TotalQuantityWithoutNumberOfPacks,
    /// The total of a line with packs is the pack size × the number of packs
    TotalQuantityDoesNotMatchPacks,
}

pub struct TenderLineNode {
    pub detail: TenderLineDetail,
}

#[Object]
impl TenderLineNode {
    pub async fn id(&self) -> &str {
        &self.detail.line.id
    }

    pub async fn tender_id(&self) -> &str {
        &self.detail.line.tender_id
    }

    pub async fn line_number(&self) -> i64 {
        self.detail.line.line_number
    }

    pub async fn item_id(&self) -> &str {
        &self.detail.line.item_id
    }

    pub async fn item_code(&self) -> &str {
        &self.detail.item.item_code
    }

    /// The item's current name in Planning, and the name kept at confirmation from then on
    pub async fn item_name(&self) -> &str {
        &self.detail.item.item_name
    }

    /// The item's current unit in Planning, and the unit kept at confirmation from then on
    pub async fn unit_name(&self) -> Option<&str> {
        self.detail.item.unit_name.as_deref()
    }

    /// The item's product specifications kept at confirmation. Empty in Planning: the item
    /// record holds none yet
    pub async fn product_specifications(&self) -> Option<&str> {
        self.detail.item.product_specifications.as_deref()
    }

    pub async fn item(&self, ctx: &Context<'_>) -> Result<ItemNode> {
        let item_id = &self.detail.line.item_id;
        let loader = ctx.get_loader::<DataLoader<ItemLoader>>();
        loader
            .load_one(item_id.clone())
            .await?
            .map(ItemNode::from_domain)
            .ok_or_else(|| {
                StandardGraphqlError::InternalError(format!(
                    "Cannot find item ({item_id}) on tender line ({})",
                    self.detail.line.id
                ))
                .extend()
            })
    }

    /// The preferred pack size
    pub async fn pack_size(&self) -> Option<f64> {
        self.detail.line.pack_size
    }

    pub async fn number_of_packs(&self) -> Option<i32> {
        self.detail.line.number_of_packs
    }

    /// In the item's unit
    pub async fn total_quantity(&self) -> Option<f64> {
        self.detail.line.total_quantity
    }

    /// Shown to suppliers
    pub async fn supply_conditions(&self) -> Option<&str> {
        self.detail.line.supply_conditions.as_deref()
    }

    /// For the team only, never shown to suppliers
    pub async fn internal_comment(&self) -> Option<&str> {
        self.detail.line.internal_comment.as_deref()
    }

    /// Per unit, in the store's currency
    pub async fn estimated_price_per_unit(&self) -> Option<f64> {
        self.detail.line.estimated_price_per_unit
    }

    /// The line has no total quantity, so the tender can't be confirmed
    pub async fn is_incomplete(&self) -> bool {
        self.detail.is_incomplete
    }

    /// The item is on another line of the tender
    pub async fn is_duplicate(&self) -> bool {
        !self.detail.duplicate_line_numbers.is_empty()
    }

    /// The numbers of the tender's other lines for the same item
    pub async fn duplicate_line_numbers(&self) -> &[i64] {
        &self.detail.duplicate_line_numbers
    }
}

#[derive(SimpleObject)]
pub struct TenderLineConnector {
    pub total_count: u32,
    pub nodes: Vec<TenderLineNode>,
}

impl TenderLineConnector {
    pub fn from_domain(details: Vec<TenderLineDetail>) -> TenderLineConnector {
        TenderLineConnector {
            total_count: details.len() as u32,
            nodes: details
                .into_iter()
                .map(|detail| TenderLineNode { detail })
                .collect(),
        }
    }
}
