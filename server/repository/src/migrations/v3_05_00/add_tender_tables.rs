use crate::migrations::*;

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "add_tender_tables"
    }

    // The tender tables never sync (tenders are run only on the central server), so they have
    // no changelog triggers or sync registration. Their enums are stored as TEXT.
    //
    // A tender's `advertising_route` is blank until it is chosen: on a central server connected
    // to HSH, a competitive tender starts with no route, and the Source tab asks how it will
    // reach suppliers (spec/procurement/sourcing/rules.md, "Advertising route").
    //
    // The `hsh_` columns hold what Health Supply Hub (HSH) knows of a tender
    // (spec/procurement/data.md § tender, § tender_quote, § tender_document).
    // - `hsh_upload_started_datetime` is set when the tender's upload to HSH starts: from then on
    //   part of it may be on HSH, so what HSH holds can't be corrected and the tender is held as
    //   it is (spec/procurement/hsh/rules.md § what HSH locks).
    // - `hsh_uploaded_datetime` and `hsh_uploaded_by` record when the upload completed and who
    //   uploaded it.
    // - A quote's `hsh_quote_line_id` and a document's `hsh_file_id` mark what a download from
    //   HSH brought, so a second download skips what it already has. Each is unique across the
    //   whole table, not only within its tender: HSH's ids are its own, and a quote line or file
    //   belongs to one tender on HSH.
    //
    // Each version of a tender document is a `tender_document_version` row, naming the file
    // stored under the document. A removed version keeps its row, marked removed, because its
    // file is kept. So does a version whose document is deleted with its tender, supplier or
    // quote, which is why `tender_document_id` has no foreign key.
    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        sql!(
            connection,
            r#"
                CREATE TABLE tender (
                    id TEXT NOT NULL PRIMARY KEY,
                    store_id TEXT NOT NULL REFERENCES store(id),
                    tender_number BIGINT NOT NULL,
                    status TEXT NOT NULL,
                    sourcing_type TEXT NOT NULL,
                    advertising_route TEXT,
                    description TEXT,
                    method TEXT,
                    term TEXT,
                    contract_period_years INTEGER,
                    contract_period_months INTEGER,
                    contract_period_days INTEGER,
                    contract_end_date {DATE},
                    incoterm TEXT,
                    notes TEXT,
                    reference TEXT,
                    response_deadline_datetime {DATETIME},
                    planned_advertisement_datetime {DATETIME},
                    workflow TEXT NOT NULL,
                    custom_fields {JSONB},
                    created_datetime {DATETIME} NOT NULL,
                    created_by TEXT NOT NULL REFERENCES user_account(id),
                    confirmed_datetime {DATETIME},
                    confirmed_by TEXT REFERENCES user_account(id),
                    finalise_reason TEXT,
                    finalise_comment TEXT,
                    advertised_datetime {DATETIME},
                    responses_received_datetime {DATETIME},
                    evaluation_datetime {DATETIME},
                    negotiation_and_award_datetime {DATETIME},
                    finalised_datetime {DATETIME},
                    exchange_rates_confirmed_datetime {DATETIME},
                    hsh_upload_started_datetime {DATETIME},
                    hsh_uploaded_datetime {DATETIME},
                    hsh_uploaded_by TEXT REFERENCES user_account(id)
                );
                CREATE INDEX index_tender_store_id ON tender (store_id);

                CREATE TABLE tender_line (
                    id TEXT NOT NULL PRIMARY KEY,
                    tender_id TEXT NOT NULL REFERENCES tender(id),
                    item_link_id TEXT NOT NULL REFERENCES item_link(id),
                    line_number BIGINT NOT NULL,
                    item_name TEXT,
                    unit_name TEXT,
                    product_specifications TEXT,
                    pack_size {DOUBLE},
                    number_of_packs INTEGER,
                    total_quantity {DOUBLE},
                    supply_conditions TEXT,
                    internal_comment TEXT,
                    estimated_price_per_unit {DOUBLE},
                    evaluation_note TEXT,
                    is_ranked_by_hand BOOLEAN NOT NULL DEFAULT false,
                    UNIQUE (tender_id, line_number)
                );
                CREATE INDEX index_tender_line_item_link_id ON tender_line (item_link_id);

                CREATE TABLE tender_supplier (
                    id TEXT NOT NULL PRIMARY KEY,
                    tender_id TEXT NOT NULL REFERENCES tender(id),
                    supplier_name_link_id TEXT NOT NULL REFERENCES name_link(id),
                    added_by TEXT NOT NULL,
                    date_sent {DATE},
                    date_responded {DATE},
                    supplier_reference TEXT,
                    valid_until_date {DATE},
                    supplier_comment TEXT,
                    notes TEXT,
                    quotes_file_name TEXT,
                    quotes_loaded_datetime {DATETIME},
                    UNIQUE (tender_id, supplier_name_link_id)
                );
                CREATE INDEX index_tender_supplier_supplier_name_link_id
                    ON tender_supplier (supplier_name_link_id);

                CREATE TABLE tender_quote (
                    id TEXT NOT NULL PRIMARY KEY,
                    tender_supplier_id TEXT NOT NULL REFERENCES tender_supplier(id),
                    tender_line_id TEXT NOT NULL REFERENCES tender_line(id),
                    evaluation_outcome TEXT NOT NULL,
                    is_preferred BOOLEAN NOT NULL DEFAULT false,
                    rank INTEGER,
                    change_reason TEXT,
                    supplier_reference TEXT,
                    offered_number_of_packs {DOUBLE} NOT NULL,
                    offered_pack_size {DOUBLE} NOT NULL,
                    price_per_pack {DOUBLE} NOT NULL,
                    currency_id TEXT NOT NULL REFERENCES currency(id),
                    shelf_life TEXT NOT NULL,
                    manufacturer TEXT NOT NULL,
                    manufacturer_link_id TEXT REFERENCES name_link(id),
                    delivery_time TEXT NOT NULL,
                    delivery_method TEXT NOT NULL,
                    supplier_comment TEXT,
                    price_adjustment_percent {DOUBLE} NOT NULL DEFAULT 0,
                    evaluator_comment TEXT,
                    hsh_quote_line_id TEXT
                );
                CREATE INDEX index_tender_quote_tender_supplier_id ON tender_quote (tender_supplier_id);
                CREATE INDEX index_tender_quote_tender_line_id ON tender_quote (tender_line_id);
                CREATE INDEX index_tender_quote_currency_id ON tender_quote (currency_id);
                CREATE INDEX index_tender_quote_manufacturer_link_id
                    ON tender_quote (manufacturer_link_id) WHERE manufacturer_link_id IS NOT NULL;
                CREATE UNIQUE INDEX index_tender_quote_hsh_quote_line_id
                    ON tender_quote (hsh_quote_line_id);

                CREATE TABLE tender_exchange_rate (
                    id TEXT NOT NULL PRIMARY KEY,
                    tender_id TEXT NOT NULL REFERENCES tender(id),
                    currency_id TEXT NOT NULL REFERENCES currency(id),
                    rate {DOUBLE} NOT NULL,
                    rate_date {DATE} NOT NULL,
                    UNIQUE (tender_id, currency_id)
                );

                CREATE TABLE tender_contract (
                    id TEXT NOT NULL PRIMARY KEY,
                    tender_supplier_id TEXT NOT NULL UNIQUE REFERENCES tender_supplier(id)
                );

                CREATE TABLE tender_document (
                    id TEXT NOT NULL PRIMARY KEY,
                    tender_id TEXT NOT NULL REFERENCES tender(id),
                    tender_supplier_id TEXT REFERENCES tender_supplier(id),
                    tender_quote_id TEXT REFERENCES tender_quote(id),
                    tender_contract_id TEXT REFERENCES tender_contract(id),
                    purpose TEXT NOT NULL,
                    hsh_file_id TEXT,
                    CHECK (
                        (CASE WHEN tender_supplier_id IS NULL THEN 0 ELSE 1 END)
                        + (CASE WHEN tender_quote_id IS NULL THEN 0 ELSE 1 END)
                        + (CASE WHEN tender_contract_id IS NULL THEN 0 ELSE 1 END)
                        <= 1
                    )
                );
                CREATE INDEX index_tender_document_tender_id ON tender_document (tender_id);
                CREATE INDEX index_tender_document_tender_supplier_id
                    ON tender_document (tender_supplier_id);
                CREATE INDEX index_tender_document_tender_quote_id ON tender_document (tender_quote_id);
                CREATE INDEX index_tender_document_tender_contract_id
                    ON tender_document (tender_contract_id);
                CREATE UNIQUE INDEX index_tender_document_hsh_file_id
                    ON tender_document (hsh_file_id);

                CREATE TABLE tender_document_version (
                    id TEXT NOT NULL PRIMARY KEY,
                    tender_document_id TEXT NOT NULL,
                    file_name TEXT NOT NULL,
                    mime_type TEXT,
                    total_bytes INTEGER NOT NULL,
                    created_datetime {DATETIME} NOT NULL,
                    created_by TEXT NOT NULL REFERENCES user_account(id),
                    removed_datetime {DATETIME}
                );
                CREATE INDEX index_tender_document_version_tender_document_id
                    ON tender_document_version (tender_document_id);
            "#
        )?;

        Ok(())
    }
}
