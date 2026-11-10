//! A tender's exchange rates (spec/procurement/evaluation).

// A part with no operations is `EmptyMutation`, async-graphql's object with no fields: an
// `#[Object]` must have at least one field, and the part adds nothing to the schema.
// TO-DO: replace each alias with this folder's own `#[Object]` struct when it has an operation.
pub type TenderExchangeRateQueries = async_graphql::EmptyMutation;
pub type TenderExchangeRateMutations = async_graphql::EmptyMutation;
