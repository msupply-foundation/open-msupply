use async_graphql::*;
use graphql_core::{ContextExt, standard_graphql_error::validate_auth};
use service::{
    auth::{Resource, ResourceAccessRequest},
    ledger_fix::find_ledger_discrepancies::find_stock_line_ledger_discrepancies,
};

/// Ids of the stock lines on this site's active stores whose ledger doesn't add up to their
/// stock on hand — what the ledger fix driver checks for. The e2e suites check this after each
/// test, so a change that breaks a ledger fails the test that broke it.
pub fn stock_line_ledger_discrepancies(ctx: &Context<'_>) -> Result<Vec<String>> {
    validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::ServerAdmin,
            store_id: None,
            require_central_standalone: false,
        },
    )?;

    let service_context = ctx.service_provider().basic_context()?;
    Ok(find_stock_line_ledger_discrepancies(
        &service_context.connection,
        None,
    )?)
}
