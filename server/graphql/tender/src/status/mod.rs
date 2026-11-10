//! A tender's status moves (spec/procurement).

// A part with no operations is `EmptyMutation`, async-graphql's object with no fields: an
// `#[Object]` must have at least one field, and the part adds nothing to the schema.
// TO-DO: replace each alias with this folder's own `#[Object]` struct when it has an operation.
pub type TenderStatusQueries = async_graphql::EmptyMutation;
pub type TenderStatusMutations = async_graphql::EmptyMutation;
