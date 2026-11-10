use async_graphql::Enum;

/// How a competitive tender asks for quotes. Shared by the tender API and the global
/// preference listing the methods evaluated price blind.
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "repository::TenderMethod")]
pub enum TenderMethod {
    Rfq,
    Rft,
}
