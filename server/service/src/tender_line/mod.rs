//! Tender lines (spec/procurement/items): what a tender is for, one item per line, with its
//! quantity, notes, estimated price and number. Lines are added, changed, deleted and moved
//! only while the tender is in Planning; the internal comment changes until it is finalised.

use crate::{InputWithResult, PluginOrRepositoryError, service_provider::ServiceContext};
use chrono::FixedOffset;
use repository::TenderLineRow;

pub(crate) mod common;
pub mod delete;
pub mod import;
pub mod insert;
pub mod item_history;
pub(crate) mod log;
pub mod move_lines;
pub mod quantity;
pub mod query;
pub mod update;

#[cfg(test)]
mod test;
#[cfg(test)]
pub(crate) mod test_util;

pub use common::ShownItemDetails;
pub use delete::{DeleteTenderLineError, delete_tender_line, delete_tender_lines};
pub use import::{
    ImportTenderLineInput, ImportTenderLinesError, ImportTenderLinesInput, import_tender_lines,
};
pub use insert::{InsertTenderLineError, InsertTenderLineInput, insert_tender_line};
pub use item_history::{TenderItemHistory, TenderItemPeriod, get_tender_item_history};
pub use move_lines::{MoveTenderLinesError, MoveTenderLinesInput, move_tender_lines};
pub use quantity::{TenderLineQuantity, TenderLineQuantityError, TenderLineQuantityInput};
pub use query::{TenderLineDetail, TenderLinesError, TenderLinesFilter, get_tender_lines};
pub use update::{UpdateTenderLineError, UpdateTenderLineInput, update_tender_line};

pub trait TenderLineServiceTrait: Sync + Send {
    fn get_tender_lines(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        tender_id: &str,
        filter: TenderLinesFilter,
    ) -> Result<Vec<TenderLineDetail>, TenderLinesError> {
        get_tender_lines(ctx, store_id, tender_id, filter)
    }

    fn get_tender_item_history(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        item_id: &str,
        time_zone: FixedOffset,
    ) -> Result<TenderItemHistory, PluginOrRepositoryError> {
        get_tender_item_history(ctx, store_id, item_id, time_zone)
    }

    fn insert_tender_line(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: InsertTenderLineInput,
    ) -> Result<TenderLineRow, InsertTenderLineError> {
        insert_tender_line(ctx, store_id, input)
    }

    fn update_tender_line(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: UpdateTenderLineInput,
    ) -> Result<TenderLineRow, UpdateTenderLineError> {
        update_tender_line(ctx, store_id, input)
    }

    fn delete_tender_line(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        id: &str,
    ) -> Result<String, DeleteTenderLineError> {
        delete_tender_line(ctx, store_id, id)
    }

    fn delete_tender_lines(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        ids: Vec<String>,
    ) -> Vec<InputWithResult<String, Result<String, DeleteTenderLineError>>> {
        delete_tender_lines(ctx, store_id, ids)
    }

    fn move_tender_lines(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: MoveTenderLinesInput,
    ) -> Result<Vec<TenderLineRow>, MoveTenderLinesError> {
        move_tender_lines(ctx, store_id, input)
    }

    fn import_tender_lines(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: ImportTenderLinesInput,
    ) -> Result<Vec<TenderLineRow>, ImportTenderLinesError> {
        import_tender_lines(ctx, store_id, input)
    }
}

pub struct TenderLineService;
impl TenderLineServiceTrait for TenderLineService {}
