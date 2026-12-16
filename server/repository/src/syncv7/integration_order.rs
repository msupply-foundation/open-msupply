use crate::ChangelogTableName;

/// Tables in FK dependency order. The integration loop processes each
/// table's sync_buffer rows before moving to the next, so FK parents
/// are always integrated before their children.
pub const INTEGRATION_ORDER: &[ChangelogTableName] = &[
    ChangelogTableName::Abbreviation,
    ChangelogTableName::AssetClass,
    ChangelogTableName::AssetLogReason,
    ChangelogTableName::AssetProperty,
    ChangelogTableName::BackendPlugin,
    ChangelogTableName::Campaign,
    ChangelogTableName::Category,
    ChangelogTableName::Context,
    ChangelogTableName::Currency,
    ChangelogTableName::Demographic,
    ChangelogTableName::Diagnosis,
    ChangelogTableName::FormSchema,
    ChangelogTableName::FrontendPlugin,
    ChangelogTableName::HelpDocument,
    ChangelogTableName::InsuranceProvider,
    ChangelogTableName::LocationType,
    ChangelogTableName::MasterList,
    ChangelogTableName::NameTag,
    ChangelogTableName::PeriodSchedule,
    ChangelogTableName::Printer,
    ChangelogTableName::Property,
    // custom_field must precede its children (custom_field_option / custom_field_scope
    // both FK custom_field.id via custom_field_id).
    ChangelogTableName::CustomField,
    ChangelogTableName::CustomFieldOption,
    ChangelogTableName::CustomFieldScope,
    ChangelogTableName::ReasonOption,
    ChangelogTableName::ShippingMethod,
    ChangelogTableName::Site,
    ChangelogTableName::StorePreference,
    ChangelogTableName::SyncFileReference,
    ChangelogTableName::SystemLog,
    ChangelogTableName::Unit,
    ChangelogTableName::UserAccount,
    ChangelogTableName::VVMStatus,
    ChangelogTableName::Warning,
    ChangelogTableName::AssetCategory,
    ChangelogTableName::DemographicIndicator,
    ChangelogTableName::DocumentRegistry,
    ChangelogTableName::Item,
    ChangelogTableName::Name,
    // Updates the name row's properties column, so must follow Name. No FK records this.
    ChangelogTableName::NameOmsFields,
    ChangelogTableName::NameProperty,
    ChangelogTableName::Period,
    ChangelogTableName::Program,
    ChangelogTableName::Report,
    ChangelogTableName::AssetCatalogueType,
    ChangelogTableName::Contact,
    ChangelogTableName::Document,
    ChangelogTableName::Encounter,
    ChangelogTableName::ItemCategoryJoin,
    ChangelogTableName::ItemDirection,
    ChangelogTableName::ItemVariant,
    ChangelogTableName::ItemWarningJoin,
    ChangelogTableName::MasterListLine,
    ChangelogTableName::MasterListNameJoin,
    ChangelogTableName::NameInsuranceJoin,
    ChangelogTableName::NameTagJoin,
    ChangelogTableName::ProgramEvent,
    ChangelogTableName::ProgramIndicator,
    ChangelogTableName::ProgramRequisitionSettings,
    ChangelogTableName::Store,
    ChangelogTableName::VaccineCourse,
    ChangelogTableName::ActivityLog,
    ChangelogTableName::BarcodeProposal,
    ChangelogTableName::ConsumptionEstimate,
    ChangelogTableName::CommonMedicine,
    ChangelogTableName::AssetCatalogueItem,
    ChangelogTableName::AncillaryItem,
    ChangelogTableName::BundledItem,
    ChangelogTableName::Clinician,
    ChangelogTableName::ContactForm,
    ChangelogTableName::ContactTrace,
    ChangelogTableName::IndicatorColumn,
    ChangelogTableName::IndicatorLine,
    ChangelogTableName::Location,
    ChangelogTableName::NameStoreJoin,
    ChangelogTableName::PackagingVariant,
    ChangelogTableName::PluginData,
    ChangelogTableName::Preference,
    ChangelogTableName::ProgramEnrolment,
    ChangelogTableName::ProgramRequisitionOrderType,
    ChangelogTableName::PrescriptionRequest,
    ChangelogTableName::PurchaseOrder,
    ChangelogTableName::Requisition,
    ChangelogTableName::RnrForm,
    ChangelogTableName::SyncMessage,
    ChangelogTableName::UserPermission,
    ChangelogTableName::UserStoreJoin,
    ChangelogTableName::VaccineCourseDose,
    ChangelogTableName::VaccineCourseItem,
    ChangelogTableName::VaccineCourseStoreConfig,
    ChangelogTableName::Asset,
    ChangelogTableName::ClinicianStoreJoin,
    ChangelogTableName::IndicatorValue,
    ChangelogTableName::Invoice,
    ChangelogTableName::ItemStoreJoin,
    ChangelogTableName::PrescriptionRequestLine,
    ChangelogTableName::PurchaseOrderLine,
    ChangelogTableName::RequisitionLine,
    ChangelogTableName::RnrFormLine,
    ChangelogTableName::Sensor,
    ChangelogTableName::StockLine,
    ChangelogTableName::Vaccination,
    ChangelogTableName::AssetInternalLocation,
    ChangelogTableName::AssetLog,
    ChangelogTableName::InvoiceLine,
    ChangelogTableName::LocationMovement,
    ChangelogTableName::StockRelocation,
    ChangelogTableName::Stocktake,
    ChangelogTableName::TemperatureBreach,
    ChangelogTableName::StockRelocationLine,
    ChangelogTableName::StocktakeLine,
    ChangelogTableName::TemperatureLog,
    ChangelogTableName::TemperatureSummary,
    ChangelogTableName::VVMStatusLog,
];

/// Variants not yet wired up to v7. Move each into `INTEGRATION_ORDER`
/// as its translator is implemented. Delete this const (and the related
/// checks in the test) once empty.
pub const NOT_YET_IN_V7: &[ChangelogTableName] = &[];

#[cfg(all(test, feature = "postgres"))]
mod tests {
    use super::*;
    use crate::{StorageConnection, mock::MockDataInserts, test_db::setup_all};
    use diesel::prelude::*;
    use std::collections::{HashMap, HashSet, VecDeque};
    use strum::IntoEnumIterator;
    use topological_sort::TopologicalSort;

    // ---- Report type and checker under test ----

    /// Synced tables with no table of their own: (alias, the table whose rows it updates).
    const ALIASES: &[(&str, &str)] = &[("name_oms_fields", "name")];

    #[derive(QueryableByName)]
    struct TableRow {
        #[diesel(sql_type = diesel::sql_types::Text)]
        table_name: String,
    }

    #[derive(QueryableByName, Debug, Clone)]
    struct FkRow {
        #[diesel(sql_type = diesel::sql_types::Text)]
        child_table: String,
        #[diesel(sql_type = diesel::sql_types::Text)]
        parent_table: String,
    }

    #[derive(Debug, Default, PartialEq, Eq)]
    struct IntegrationOrderReport {
        /// Tables that appear more than once in `tables_in_order`. Sorted.
        duplicates: Vec<String>,
        /// Tables in `all_tables` that are not covered by `tables_in_order`
        /// or `skipped`. Sorted.
        missing: Vec<String>,
        /// (child, parent) pairs where `child` appears at or before `parent`
        /// in `tables_in_order`. Sorted.
        fk_violations: Vec<(String, String)>,
        /// Topologically sorted order (FK parents before children). Only
        /// populated when `fk_violations` is non-empty.
        suggested_order: Vec<String>,
        /// Tables in `tables_in_order` with no table in the schema and no
        /// entry in `aliases`. Sorted.
        undeclared_aliases: Vec<String>,
    }

    impl IntegrationOrderReport {
        fn is_ok(&self) -> bool {
            self.duplicates.is_empty()
                && self.missing.is_empty()
                && self.fk_violations.is_empty()
                && self.undeclared_aliases.is_empty()
        }
    }

    /// Validates `tables_in_order` against these rules:
    /// 1. No duplicates within `tables_in_order`.
    /// 2. Every `all_tables` entry is in `tables_in_order` or `skipped`.
    /// 3. `tables_in_order` respects every FK constraint in the `public`
    ///    schema, traversing through non-listed intermediates (e.g. `_link`
    ///    tables) so `invoice_line -> item_link -> item` is treated as
    ///    `invoice_line` depending on `item`.
    /// 4. Every table with no table in the schema is in `aliases`, and comes
    ///    after the table it updates.
    fn check_integration_order(
        connection: &StorageConnection,
        tables_in_order: &[&str],
        all_tables: &[&str],
        skipped: &[&str],
        aliases: &[(&str, &str)],
    ) -> IntegrationOrderReport {
        let mut report = IntegrationOrderReport::default();

        // (1) Duplicates.
        let mut seen: HashSet<&str> = HashSet::new();
        for t in tables_in_order {
            if !seen.insert(t) {
                report.duplicates.push(t.to_string());
            }
        }
        report.duplicates.sort();
        report.duplicates.dedup();

        // (2) Missing.
        let covered: HashSet<&str> = tables_in_order
            .iter()
            .chain(skipped.iter())
            .copied()
            .collect();
        for t in all_tables {
            if !covered.contains(t) {
                report.missing.push(t.to_string());
            }
        }
        report.missing.sort();

        // (3) FK ordering.
        let fk_query = r#"
            SELECT DISTINCT
                tc.table_name   AS child_table,
                ccu.table_name  AS parent_table
            FROM information_schema.table_constraints  tc
            JOIN information_schema.constraint_column_usage ccu
              ON tc.constraint_name = ccu.constraint_name
             AND tc.table_schema    = ccu.table_schema
            WHERE tc.constraint_type = 'FOREIGN KEY'
              AND tc.table_schema    = 'public'
              AND tc.table_name     <> ccu.table_name
        "#;

        let all_fks: Vec<FkRow> = diesel::sql_query(fk_query)
            .load(connection.lock().connection())
            .expect("failed to query information_schema for FK constraints");

        let mut parents_of: HashMap<String, Vec<String>> = HashMap::new();
        for fk in &all_fks {
            parents_of
                .entry(fk.child_table.clone())
                .or_default()
                .push(fk.parent_table.clone());
        }

        let in_order_set: HashSet<String> = tables_in_order.iter().map(|t| t.to_string()).collect();

        // BFS from each listed table, hopping through non-listed intermediates
        // to find transitive listed-table parents.
        let mut deps: Vec<(String, String)> = Vec::new();
        for child in &in_order_set {
            let mut queue: VecDeque<String> = VecDeque::new();
            let mut visited: HashSet<String> = HashSet::new();
            queue.push_back(child.clone());
            visited.insert(child.clone());

            while let Some(current) = queue.pop_front() {
                let Some(parents) = parents_of.get(&current) else {
                    continue;
                };
                for parent in parents {
                    if !visited.insert(parent.clone()) {
                        continue;
                    }
                    if in_order_set.contains(parent) {
                        deps.push((child.clone(), parent.clone()));
                    } else {
                        queue.push_back(parent.clone());
                    }
                }
            }
        }

        // (4) Aliases.
        let schema_tables: HashSet<String> = diesel::sql_query(
            "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
        )
        .load::<TableRow>(connection.lock().connection())
        .expect("failed to query information_schema for tables")
        .into_iter()
        .map(|t| t.table_name)
        .collect();
        for t in tables_in_order {
            if schema_tables.contains(*t) {
                continue;
            }
            match aliases.iter().find(|(alias, _)| alias == t) {
                Some((alias, table)) if in_order_set.contains(*table) => {
                    deps.push((alias.to_string(), table.to_string()))
                }
                // An alias whose target is no table, such as a misspelled one.
                Some((_, table)) if !schema_tables.contains(*table) => {
                    report.undeclared_aliases.push(t.to_string())
                }
                // A table missing from the order is already reported as missing.
                Some(_) => {}
                None => report.undeclared_aliases.push(t.to_string()),
            }
        }
        report.undeclared_aliases.sort();

        let position: HashMap<String, usize> = tables_in_order
            .iter()
            .enumerate()
            .map(|(i, t)| (t.to_string(), i))
            .collect();

        report.fk_violations = deps
            .iter()
            .filter(|(child, parent)| position[parent] >= position[child])
            .cloned()
            .collect();
        report.fk_violations.sort();

        if report.fk_violations.is_empty() {
            return report;
        }

        let mut ts = TopologicalSort::<String>::new();
        for table in &in_order_set {
            ts.insert(table.clone());
        }
        for (child, parent) in &deps {
            ts.add_dependency(parent.clone(), child.clone());
        }
        loop {
            let mut next = ts.pop_all();
            if next.is_empty() {
                assert!(ts.is_empty(), "FK graph has a cycle");
                break;
            }
            next.sort();
            report.suggested_order.extend(next);
        }

        report
    }

    // ---- Main test ----

    /// Verifies INTEGRATION_ORDER is up to date with the schema: every
    /// variant is accounted for (here or in NOT_YET_IN_V7) and the order
    /// respects every FK constraint. On failure, prints a suggested order.
    #[actix_rt::test]
    async fn integration_order_is_up_to_date() {
        let (_, connection, _, _) =
            setup_all("test_sync_v7_integration_order", MockDataInserts::none()).await;

        let in_order: Vec<String> = INTEGRATION_ORDER.iter().map(|t| t.to_string()).collect();
        // `Other(..)` is a fallback for unrecognised table names, not a real schema table,
        // so it has no integration slot and is excluded from the coverage check.
        let all_tables: Vec<String> = ChangelogTableName::iter()
            .filter(|t| !matches!(t, ChangelogTableName::Other(_)))
            .map(|t| t.to_string())
            .collect();
        let skipped: Vec<String> = NOT_YET_IN_V7.iter().map(|t| t.to_string()).collect();

        let in_order_refs: Vec<&str> = in_order.iter().map(String::as_str).collect();
        let all_refs: Vec<&str> = all_tables.iter().map(String::as_str).collect();
        let skipped_refs: Vec<&str> = skipped.iter().map(String::as_str).collect();
        let report = check_integration_order(
            &connection,
            &in_order_refs,
            &all_refs,
            &skipped_refs,
            ALIASES,
        );
        if report.is_ok() {
            return;
        }

        let mut msg = String::new();
        if !report.duplicates.is_empty() {
            msg.push_str(&format!(
                "\nDuplicate entries in INTEGRATION_ORDER: {:?}",
                report.duplicates,
            ));
        }
        if !report.missing.is_empty() {
            msg.push_str(&format!(
                "\nChangelogTableName variants missing from INTEGRATION_ORDER: {:?}",
                report.missing,
            ));
        }
        if !report.undeclared_aliases.is_empty() {
            msg.push_str(&format!(
                "\nINTEGRATION_ORDER entries with no table (add each to ALIASES with the table it updates): {:?}",
                report.undeclared_aliases,
            ));
        }
        if !report.fk_violations.is_empty() {
            msg.push_str("\nINTEGRATION_ORDER violates FK or alias dependencies:");
            for (c, p) in &report.fk_violations {
                msg.push_str(&format!("\n  - {c} depends on {p} (but appears before it)"));
            }
            msg.push_str("\n\nSuggested order:");
            for t in &report.suggested_order {
                msg.push_str(&format!(
                    "\n    ChangelogTableName::{},",
                    snake_to_pascal(t)
                ));
            }
        }
        panic!("{}", msg);
    }

    /// Every table synced to multi-device sites must have all its FK parents
    /// synced too. Check that no FK dependencies are violated.
    #[actix_rt::test]
    async fn multi_device_synced_tables_include_fk_parents() {
        let (_, connection, _, _) = setup_all(
            "test_sync_v7_multi_device_fk_dependencies",
            MockDataInserts::none(),
        )
        .await;

        let multi_device_tables: HashSet<String> = ChangelogTableName::iter()
            .filter(|t| t.sync_style().multi_device_site)
            .map(|t| t.to_string())
            .collect();
        let changelog_tables: HashSet<String> =
            ChangelogTableName::iter().map(|t| t.to_string()).collect();

        // Same FK source as check_integration_order: child -> parent across `public`.
        let fk_query = r#"
            SELECT DISTINCT
                tc.table_name   AS child_table,
                ccu.table_name  AS parent_table
            FROM information_schema.table_constraints  tc
            JOIN information_schema.constraint_column_usage ccu
              ON tc.constraint_name = ccu.constraint_name
             AND tc.table_schema    = ccu.table_schema
            WHERE tc.constraint_type = 'FOREIGN KEY'
              AND tc.table_schema    = 'public'
              AND tc.table_name     <> ccu.table_name
        "#;
        let all_fks: Vec<FkRow> = diesel::sql_query(fk_query)
            .load(connection.lock().connection())
            .expect("failed to query information_schema for FK constraints");

        let mut parents_of: HashMap<String, Vec<String>> = HashMap::new();
        for fk in &all_fks {
            parents_of
                .entry(fk.child_table.clone())
                .or_default()
                .push(fk.parent_table.clone());
        }

        // BFS from each listed table, hopping through non-listed intermediates
        // to find transitive listed-table parents.
        let mut violations: Vec<(String, String)> = Vec::new();
        for child in &multi_device_tables {
            let mut queue: VecDeque<String> = VecDeque::new();
            let mut visited: HashSet<String> = HashSet::new();
            queue.push_back(child.clone());
            visited.insert(child.clone());

            while let Some(current) = queue.pop_front() {
                let Some(parents) = parents_of.get(&current) else {
                    continue;
                };
                for parent in parents {
                    if !visited.insert(parent.clone()) {
                        continue;
                    }
                    if changelog_tables.contains(parent) {
                        if !multi_device_tables.contains(parent) {
                            violations.push((child.clone(), parent.clone()));
                        }
                    } else {
                        queue.push_back(parent.clone());
                    }
                }
            }
        }
        violations.sort();
        violations.dedup();

        assert!(
            violations.is_empty(),
            "FK violation:  FK parent doesn't sync to multi-device sites, so the child \
             fails to integrate. Set multi_device_site: true on each parent (or false on the child):\n{}",
            violations
                .iter()
                .map(|(c, p)| format!("  - {c} depends on {p}"))
                .collect::<Vec<_>>()
                .join("\n"),
        );
    }

    // ---- Shared meta-test setup ----

    /// Creates a fresh test DB and builds the FK chain used by every
    /// meta-test (arrows are FK references):
    ///
    ///     _child_ -> _middle_ -> _parent_
    ///
    /// `_later_` and `_forgotten_` appear in the tests as
    /// string-only names (they never hit the DB) to exercise the
    /// completeness check.
    async fn setup_meta_schema(db_name: &str) -> StorageConnection {
        let (_, connection, _, _) = setup_all(db_name, MockDataInserts::none()).await;

        let ddl = [
            "CREATE TABLE _parent_ (id TEXT PRIMARY KEY)",
            "CREATE TABLE _middle_ (
                id        TEXT PRIMARY KEY,
                parent_id TEXT REFERENCES _parent_(id)
             )",
            "CREATE TABLE _child_ (
                id        TEXT PRIMARY KEY,
                middle_id TEXT REFERENCES _middle_(id)
             )",
        ];
        for stmt in ddl {
            diesel::sql_query(stmt)
                .execute(connection.lock().connection())
                .expect("failed to create meta-test tables");
        }
        connection
    }

    // ---- Meta-tests: check_integration_order correctness ----

    #[actix_rt::test]
    async fn check_integration_order_accepts_valid_input() {
        let connection = setup_meta_schema("test_sync_v7_meta_valid").await;

        let report = check_integration_order(
            &connection,
            &["_parent_", "_middle_", "_child_"],
            &["_parent_", "_middle_", "_child_", "_later_", "_forgotten_"],
            &["_later_", "_forgotten_"],
            &[],
        );

        assert!(report.is_ok(), "expected ok report, got {:?}", report);
    }

    #[actix_rt::test]
    async fn check_integration_order_detects_missing_tables() {
        let connection = setup_meta_schema("test_sync_v7_meta_missing").await;

        let report = check_integration_order(
            &connection,
            &["_parent_", "_middle_", "_child_"],
            &["_parent_", "_middle_", "_child_", "_later_", "_forgotten_"],
            &["_later_"], // _forgotten_ intentionally omitted
            &[],
        );

        assert_eq!(report.missing, ["_forgotten_"]);
        assert_eq!(report.duplicates.len(), 0);
        assert_eq!(report.fk_violations.len(), 0);
    }

    #[actix_rt::test]
    async fn check_integration_order_detects_duplicates() {
        let connection = setup_meta_schema("test_sync_v7_meta_duplicates").await;

        let report = check_integration_order(
            &connection,
            &["_parent_", "_middle_", "_middle_", "_child_"],
            &["_parent_", "_middle_", "_child_", "_later_", "_forgotten_"],
            &["_later_", "_forgotten_"],
            &[],
        );

        assert_eq!(report.duplicates, ["_middle_"]);
        assert_eq!(report.missing.len(), 0);
        assert_eq!(report.fk_violations.len(), 0);
    }

    #[actix_rt::test]
    async fn check_integration_order_detects_fk_violations() {
        let connection = setup_meta_schema("test_sync_v7_meta_fk").await;

        // Fully reversed: both FKs violated.
        let report = check_integration_order(
            &connection,
            &["_child_", "_middle_", "_parent_"],
            &["_parent_", "_middle_", "_child_", "_later_", "_forgotten_"],
            &["_later_", "_forgotten_"],
            &[],
        );
        assert_eq!(
            report.fk_violations,
            [
                ("_child_".to_string(), "_middle_".to_string()),
                ("_middle_".to_string(), "_parent_".to_string()),
            ],
        );
        assert_eq!(report.suggested_order, ["_parent_", "_middle_", "_child_"],);

        // Only _middle_ misplaced (appears after its child).
        let report = check_integration_order(
            &connection,
            &["_parent_", "_child_", "_middle_"],
            &["_parent_", "_middle_", "_child_", "_later_", "_forgotten_"],
            &["_later_", "_forgotten_"],
            &[],
        );
        assert_eq!(
            report.fk_violations,
            [("_child_".to_string(), "_middle_".to_string())],
        );
    }

    #[actix_rt::test]
    async fn check_integration_order_reports_all_failures_at_once() {
        let connection = setup_meta_schema("test_sync_v7_meta_all_failures").await;

        let report = check_integration_order(
            &connection,
            // _middle_ duplicated + order fully reversed
            &["_child_", "_middle_", "_middle_", "_parent_"],
            &["_parent_", "_middle_", "_child_", "_later_", "_forgotten_"],
            &[], // nothing skipped -> _later_ + _forgotten_ both missing
            &[],
        );

        assert_eq!(report.duplicates, ["_middle_"]);
        assert_eq!(report.missing, ["_forgotten_", "_later_"]);
        assert_eq!(
            report.fk_violations,
            [
                ("_child_".to_string(), "_middle_".to_string()),
                ("_middle_".to_string(), "_parent_".to_string()),
            ],
        );
    }

    #[actix_rt::test]
    async fn check_integration_order_detects_undeclared_aliases() {
        let connection = setup_meta_schema("test_sync_v7_meta_undeclared_alias").await;

        let report = check_integration_order(
            &connection,
            &["_parent_", "_alias_", "_middle_", "_child_"],
            &["_parent_", "_alias_", "_middle_", "_child_"],
            &[],
            &[],
        );

        assert_eq!(report.undeclared_aliases, ["_alias_"]);
        assert_eq!(report.fk_violations.len(), 0);
    }

    #[actix_rt::test]
    async fn check_integration_order_detects_alias_before_its_table() {
        let connection = setup_meta_schema("test_sync_v7_meta_alias_order").await;

        let report = check_integration_order(
            &connection,
            &["_alias_", "_parent_", "_middle_", "_child_"],
            &["_parent_", "_alias_", "_middle_", "_child_"],
            &[],
            &[("_alias_", "_parent_")],
        );

        assert_eq!(report.undeclared_aliases.len(), 0);
        assert_eq!(
            report.fk_violations,
            [("_alias_".to_string(), "_parent_".to_string())],
        );
        assert_eq!(
            report.suggested_order,
            ["_parent_", "_alias_", "_middle_", "_child_"],
        );
    }

    // ---- Misc ----

    fn snake_to_pascal(s: &str) -> String {
        s.split('_')
            .map(|w| {
                let mut chars = w.chars();
                match chars.next() {
                    Some(c) => c.to_uppercase().chain(chars).collect::<String>(),
                    None => String::new(),
                }
            })
            .collect()
    }
}
