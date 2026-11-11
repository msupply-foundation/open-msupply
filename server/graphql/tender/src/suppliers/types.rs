use async_graphql::*;
use chrono::{DateTime, NaiveDate, Utc};
use graphql_types::types::NameNode;
use repository::{Name, TenderSupplierRow};
use service::tender_supplier::{TenderSupplierCounts, TenderSupplierWithDetails};

#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "repository::TenderSupplierAddedBy")]
pub enum TenderSupplierAddedBy {
    User,
    Hsh,
}

/// How an invited supplier responded, worked out from its quotes. Holds no prices.
#[derive(SimpleObject)]
#[graphql(name = "TenderSupplierCountsNode")]
pub struct TenderSupplierCountsNode {
    /// The tender lines with at least one quote from the supplier
    pub lines_bid: u32,
    pub quotes: u32,
    /// The tender lines whose preferred quote is one of the supplier's
    pub preferred: u32,
    /// The supplier's acceptable quotes, preferred ones included
    pub acceptable: u32,
    pub disqualified: u32,
}

impl From<TenderSupplierCounts> for TenderSupplierCountsNode {
    fn from(counts: TenderSupplierCounts) -> Self {
        let TenderSupplierCounts {
            lines_bid,
            quotes,
            preferred,
            acceptable,
            disqualified,
        } = counts;
        TenderSupplierCountsNode {
            lines_bid,
            quotes,
            preferred,
            acceptable,
            disqualified,
        }
    }
}

/// A supplier invited to quote, with its response details
pub struct TenderSupplierNode {
    row: TenderSupplierRow,
    name: Name,
    counts: TenderSupplierCounts,
    can_be_removed: bool,
}

impl TenderSupplierNode {
    pub fn from_domain(supplier: TenderSupplierWithDetails) -> Self {
        let TenderSupplierWithDetails {
            tender_supplier,
            name,
            counts,
            can_be_removed,
        } = supplier;
        TenderSupplierNode {
            row: tender_supplier,
            name,
            counts,
            can_be_removed,
        }
    }
}

#[Object]
impl TenderSupplierNode {
    pub async fn id(&self) -> &str {
        &self.row.id
    }

    pub async fn tender_id(&self) -> &str {
        &self.row.tender_id
    }

    /// The supplier's record: its code, name, contact details and currency
    pub async fn supplier(&self) -> NameNode {
        NameNode::from_domain(self.name.clone())
    }

    pub async fn added_by(&self) -> TenderSupplierAddedBy {
        self.row.added_by.into()
    }

    pub async fn date_sent(&self) -> Option<NaiveDate> {
        self.row.date_sent
    }

    pub async fn date_responded(&self) -> Option<NaiveDate> {
        self.row.date_responded
    }

    /// The supplier's own reference for their whole response
    pub async fn supplier_reference(&self) -> Option<&str> {
        self.row.supplier_reference.as_deref()
    }

    /// The date the supplier's quotes are valid until
    pub async fn valid_until_date(&self) -> Option<NaiveDate> {
        self.row.valid_until_date
    }

    /// What the supplier says about their whole response
    pub async fn supplier_comment(&self) -> Option<&str> {
        self.row.supplier_comment.as_deref()
    }

    /// For staff only
    pub async fn notes(&self) -> Option<&str> {
        self.row.notes.as_deref()
    }

    /// The file the supplier's quotes were last loaded from
    pub async fn quotes_file_name(&self) -> Option<&str> {
        self.row.quotes_file_name.as_deref()
    }

    pub async fn quotes_loaded_datetime(&self) -> Option<DateTime<Utc>> {
        self.row
            .quotes_loaded_datetime
            .map(|datetime| DateTime::from_naive_utc_and_offset(datetime, Utc))
    }

    pub async fn counts(&self) -> TenderSupplierCountsNode {
        self.counts.into()
    }

    /// Whether removing the supplier would be accepted: added by a user, with no quotes, on a
    /// tender not yet finalised
    pub async fn can_be_removed(&self) -> bool {
        self.can_be_removed
    }
}

#[derive(SimpleObject)]
pub struct TenderSupplierConnector {
    pub total_count: u32,
    pub nodes: Vec<TenderSupplierNode>,
}

impl TenderSupplierConnector {
    pub fn from_domain(suppliers: Vec<TenderSupplierWithDetails>) -> Self {
        TenderSupplierConnector {
            total_count: suppliers.len() as u32,
            nodes: suppliers
                .into_iter()
                .map(TenderSupplierNode::from_domain)
                .collect(),
        }
    }
}
