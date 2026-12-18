use crate::{
    item_category::CentralCategoryNode, item_direction::CentralItemDirectionNode,
    item_warning::CentralItemWarningNode, unit::CentralUnitNode,
};
use async_graphql::*;
use graphql_types::types::{ItemNodeType, VenCategoryType};
use repository::{
    CategoryRow, Item, ItemDirectionRow, ItemRow, ItemWarningJoinRow, RepositoryError, UnitRow,
    WarningRow,
};
use service::{
    central_records::{
        item_category::categories_of_items, item_direction::directions_of_items,
        item_warning::warnings_of_items,
    },
    service_provider::ServiceContext,
};

/// An item with every field the Configure screens edit, and its unit, categories, warnings and
/// directions, so one record page shows them.
pub struct CentralItemNode {
    pub item: ItemRow,
    pub unit: Option<UnitRow>,
    pub categories: Vec<CategoryRow>,
    pub warnings: Vec<(ItemWarningJoinRow, WarningRow)>,
    pub directions: Vec<ItemDirectionRow>,
}

impl CentralItemNode {
    /// Nodes for `items`, their categories, warnings and directions read for all of them at once.
    pub fn from_items(
        ctx: &ServiceContext,
        items: Vec<Item>,
    ) -> Result<Vec<CentralItemNode>, RepositoryError> {
        let ids: Vec<String> = items.iter().map(|item| item.item_row.id.clone()).collect();
        let mut categories = categories_of_items(ctx, &ids)?;
        let mut warnings = warnings_of_items(ctx, &ids)?;
        let mut directions = directions_of_items(ctx, &ids)?;
        Ok(items
            .into_iter()
            .map(|Item { item_row, unit_row }| CentralItemNode {
                categories: categories.remove(&item_row.id).unwrap_or_default(),
                warnings: warnings.remove(&item_row.id).unwrap_or_default(),
                directions: directions.remove(&item_row.id).unwrap_or_default(),
                unit: unit_row,
                item: item_row,
            })
            .collect())
    }
}

#[Object]
impl CentralItemNode {
    pub async fn id(&self) -> &str {
        &self.item.id
    }

    pub async fn code(&self) -> &str {
        &self.item.code
    }

    pub async fn name(&self) -> &str {
        &self.item.name
    }

    /// Set when the item is added; it can't change.
    pub async fn r#type(&self) -> ItemNodeType {
        ItemNodeType::from(self.item.r#type.clone())
    }

    pub async fn is_active(&self) -> bool {
        self.item.is_active
    }

    pub async fn unit_id(&self) -> &Option<String> {
        &self.item.unit_id
    }

    pub async fn unit(&self) -> Option<CentralUnitNode> {
        self.unit.clone().map(|unit| CentralUnitNode { unit })
    }

    pub async fn default_pack_size(&self) -> f64 {
        self.item.default_pack_size
    }

    pub async fn ven_category(&self) -> VenCategoryType {
        VenCategoryType::from(self.item.ven_category.clone())
    }

    pub async fn strength(&self) -> &Option<String> {
        &self.item.strength
    }

    pub async fn is_vaccine(&self) -> bool {
        self.item.is_vaccine
    }

    pub async fn vaccine_doses(&self) -> i32 {
        self.item.vaccine_doses
    }

    pub async fn volume_per_pack(&self) -> f64 {
        self.item.volume_per_pack
    }

    pub async fn restricted_location_type_id(&self) -> &Option<String> {
        &self.item.restricted_location_type_id
    }

    pub async fn universal_code(&self) -> &Option<String> {
        &self.item.universal_code
    }

    /// The categories the item is in, deleted categories too, by name.
    pub async fn categories(&self) -> Vec<CentralCategoryNode> {
        self.categories
            .iter()
            .cloned()
            .map(|category| CentralCategoryNode { category })
            .collect()
    }

    /// Priority warnings first, then by code.
    pub async fn warnings(&self) -> Vec<CentralItemWarningNode> {
        self.warnings
            .iter()
            .cloned()
            .map(|(join, warning)| CentralItemWarningNode { join, warning })
            .collect()
    }

    /// By priority, lowest first.
    pub async fn directions(&self) -> Vec<CentralItemDirectionNode> {
        self.directions
            .iter()
            .cloned()
            .map(|direction| CentralItemDirectionNode { direction })
            .collect()
    }
}
