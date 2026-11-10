//! The documents a tender is sourced with (spec/procurement/sourcing).

// A part with no operations is `EmptyMutation`, async-graphql's object with no fields: an
// `#[Object]` must have at least one field, and the part adds nothing to the schema.
// TO-DO: replace each alias with this folder's own `#[Object]` struct when it has an operation.
pub type TenderSourceDocumentQueries = async_graphql::EmptyMutation;
pub type TenderSourceDocumentMutations = async_graphql::EmptyMutation;
