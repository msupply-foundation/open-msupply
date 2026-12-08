//! A tender's quote files: the quote template a supplier fills in, downloaded per supplier,
//! and the returned template, uploaded to record the supplier's quotes
//! (spec/procurement/sourcing).

use actix_web::web;

use crate::middleware::limit_content_length;

pub mod quote_template;
pub mod quote_upload;

pub fn config(cfg: &mut web::ServiceConfig) {
    cfg.service(web::scope("/tender_quote_template").configure(quote_template::config));
    cfg.service(
        web::scope("/tender_returned_quote_template")
            // The same limits as `/tender_documents`: the per-file size check is what users
            // should hit, not the default multipart total limit.
            .app_data(
                actix_multipart::form::MultipartFormConfig::default()
                    .total_limit(100 * 1024 * 1024),
            )
            .configure(quote_upload::config)
            .wrap(limit_content_length()),
    );
}
