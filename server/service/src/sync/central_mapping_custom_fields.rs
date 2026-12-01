use repository::{
    CustomFieldDisplayMode, CustomFieldKind, CustomFieldRow, CustomFieldRowRepository,
    CustomFieldScopeRow, CustomFieldScopeRowRepository, CustomFieldValueType, RepositoryError,
    StorageConnection,
};

/// Stable string identifiers for the code-defined legacy mapping custom_fields.
///
/// Each constant is the custom_field's **key** — and the key is the *only* identifier
/// these custom_fields have, with `kind = Legacy` marking provenance instead of a
/// `legacy_`-prefixed id. So a single constant plays three roles, all enforced by
/// the compiler:
///
/// 1. seeded here as the `custom_field` row's `id` *and* `key`;
/// 2. written as the JSONB key into `<table>.custom_fields` by the value
///    translators ([`name`](super::translations::name) /
///    [`item`](super::translations::item));
/// 3. used as the `custom_field_option.custom_field_id` by the category translators
///    ([`category`](super::translations::category) /
///    [`name_category`](super::translations::name_category)).
///
/// `custom_field.key` is globally unique. Because the key is also the id, that
/// uniqueness is automatic; the name vs item category dimensions are kept distinct
/// purely by their `name_`/`item_` prefixes (they share no bare `categoryN` key).
pub(crate) mod keys {
    // name `[name]custom1/2/3` — 4D column names are mapped onto snake_case slugs
    // by the v5 name translator (decoupled from the 4D names).
    pub(crate) const NAME_CUSTOM_1: &str = "custom_1";
    pub(crate) const NAME_CUSTOM_2: &str = "custom_2";
    pub(crate) const NAME_CUSTOM_3: &str = "custom_3";

    // item `[item]user_field_1..7` — 4D names are already snake_case, so the key
    // matches the wire field name 1:1.
    pub(crate) const ITEM_USER_FIELD_1: &str = "user_field_1";
    pub(crate) const ITEM_USER_FIELD_2: &str = "user_field_2";
    pub(crate) const ITEM_USER_FIELD_3: &str = "user_field_3";
    pub(crate) const ITEM_USER_FIELD_4: &str = "user_field_4";
    pub(crate) const ITEM_USER_FIELD_5: &str = "user_field_5";
    pub(crate) const ITEM_USER_FIELD_6: &str = "user_field_6";
    pub(crate) const ITEM_USER_FIELD_7: &str = "user_field_7";

    // item categories — main hierarchy plus two flat dimensions.
    pub(crate) const ITEM_CATEGORY_1: &str = "item_category_1";
    pub(crate) const ITEM_CATEGORY_2: &str = "item_category_2";
    pub(crate) const ITEM_CATEGORY_3: &str = "item_category_3";

    // name categories 1–6 (category1 hierarchical, 2–6 flat).
    pub(crate) const NAME_CATEGORY_1: &str = "name_category_1";
    pub(crate) const NAME_CATEGORY_2: &str = "name_category_2";
    pub(crate) const NAME_CATEGORY_3: &str = "name_category_3";
    pub(crate) const NAME_CATEGORY_4: &str = "name_category_4";
    pub(crate) const NAME_CATEGORY_5: &str = "name_category_5";
    pub(crate) const NAME_CATEGORY_6: &str = "name_category_6";

    // transaction categories — one OPTION custom_field per OG transact type, keyed
    // by the invoice type it surfaces as. `PRESCRIPTION_CATEGORY_2` is the second
    // prescription dimension (OG "pi2" Patient Type, `transact.category2_ID`).
    pub(crate) const INBOUND_SHIPMENT_CATEGORY: &str = "inbound_shipment_category";
    pub(crate) const OUTBOUND_SHIPMENT_CATEGORY: &str = "outbound_shipment_category";
    pub(crate) const PRESCRIPTION_CATEGORY: &str = "prescription_category";
    pub(crate) const SUPPLIER_RETURN_CATEGORY: &str = "supplier_return_category";
    pub(crate) const CUSTOMER_RETURN_CATEGORY: &str = "customer_return_category";
    pub(crate) const PRESCRIPTION_CATEGORY_2: &str = "prescription_category_2";

    // purchase order — prefixed, as item already owns `user_field_N`.
    pub(crate) const PURCHASE_ORDER_CATEGORY: &str = "purchase_order_category";
    pub(crate) const PURCHASE_ORDER_USER_FIELD_1: &str = "purchase_order_user_field_1";
    pub(crate) const PURCHASE_ORDER_USER_FIELD_2: &str = "purchase_order_user_field_2";

    // tender `category_ID` — 4D's tender categories are transaction categories of type "te".
    pub(crate) const TENDER_CATEGORY: &str = "tender_category";
}

/// A code-defined mSupply "mapping custom_field" — a custom_field in the new system that
/// maps to a legacy mSupply field. These are authored in code (not config) because
/// the hardcoded v5 import translators depend on their `key` and `value_type`;
/// changing those beyond visibility breaks the import.
struct MappingCustomField {
    /// The custom_field's sole identifier: the JSONB key written into
    /// `<table>.custom_fields` by the v5 import, and also seeded as the
    /// `custom_field.id` (the key *is* the id — see [`keys`]). Never change once
    /// released. Always one of the [`keys`] constants.
    key: &'static str,
    /// Initial display name, used only when the row is first created. Once a
    /// row exists its name is owned by the label sync (mSupply's configurable
    /// field labels, see `translations/legacy_field_labels.rs`) — the seeder
    /// never overwrites it.
    name: &'static str,
    value_type: CustomFieldValueType,
    /// Per-scope display mode applied to each `custom_field_scope` row this
    /// definition seeds. `Prominent` promotes the custom_field to the scope's
    /// primary surface (e.g. the invoice detail-view toolbar); most mappings are
    /// plain `Visible`. Only applied on create — a later admin edit is preserved.
    display_mode: CustomFieldDisplayMode,
    /// Scopes the custom_field applies to (one `custom_field_scope` row per
    /// entry). A definition can be visible on more than one scope — names'
    /// `custom1/2/3` are shared by every name role, so they map to `"customer"`,
    /// `"supplier"` and `"patient"` (the three name scopes a `NameNode` resolves
    /// against — see the resolver in `graphql/types/.../name.rs`).
    scopes: &'static [&'static str],
}

/// The full set of legacy mSupply mapping custom_fields. Add new ones here; the
/// central server seeds them on its next sync and they fan out to v7 remotes
/// from there.
///
/// The **order of entries defines the per-scope display order**: each entry's
/// index becomes its `sort_order` rank in `seed_central_mapping_custom_fields`,
/// and fields render in that order within each scope they map to. Fields on
/// different scopes never interact, so the item and name groups below can be
/// interleaved freely — the order that matters is the relative order *within* a
/// scope. Reordering entries here changes display order on the next central sync.
static MAPPING_CUSTOM_FIELDS: &[MappingCustomField] = {
    use keys::*;
    // Import value-type/display-mode variants explicitly rather than glob-importing
    // both enums: each carries an `Other` variant, so two globs would clash.
    use CustomFieldDisplayMode::{Prominent, Visible};
    use CustomFieldValueType::{Boolean, Option, Real, Text};
    &[
        // ===== item scope: categories first, then user fields =====

        // item categories — a single OPTION custom_field whose options are the
        // mSupply `item_category*` levels. Unlike the plain user fields below, its
        // *options* are not seeded here: they are authored dynamically by the v5
        // category import (`translations/category.rs`, central-only) as
        // `custom_field_option` rows. The item stores the leaf `category_ID` under
        // this key. See the custom_fields dev doc — this is the deliberate "hard"
        // mapping test.
        MappingCustomField {
            key: ITEM_CATEGORY_1,
            name: "Category",
            value_type: Option,
            display_mode: Visible,
            scopes: &["item"],
        },
        // item categories 2 & 3 — two additional *flat* OPTION dimensions
        // (`[item]category2_ID`/`category3_ID` → `item_category2`/`item_category3`,
        // which have no level tables). Options are authored by the category import
        // (`translations/category.rs`, central-only); the item stores the chosen id
        // under these keys. Keys are prefixed `item_category*` (globally-unique
        // `custom_field.key`, distinct from name's `name_category*`).
        MappingCustomField {
            key: ITEM_CATEGORY_2,
            name: "Category 2",
            value_type: Option,
            display_mode: Visible,
            scopes: &["item"],
        },
        MappingCustomField {
            key: ITEM_CATEGORY_3,
            name: "Category 3",
            value_type: Option,
            display_mode: Visible,
            scopes: &["item"],
        },
        // item `[item]user_field_1..7` — 4D names are already snake_case, so the
        // key matches the wire field 1:1. Value types come from the 4D catalog.
        // Deliberate display order (not strictly ascending): 1, 2, 3, 5, 6, 4, 7.
        MappingCustomField {
            key: ITEM_USER_FIELD_1,
            name: "User field 1",
            value_type: Text,
            display_mode: Visible,
            scopes: &["item"],
        },
        MappingCustomField {
            key: ITEM_USER_FIELD_2,
            name: "User field 2",
            value_type: Text,
            display_mode: Visible,
            scopes: &["item"],
        },
        MappingCustomField {
            key: ITEM_USER_FIELD_3,
            name: "User field 3",
            value_type: Text,
            display_mode: Visible,
            scopes: &["item"],
        },
        MappingCustomField {
            key: ITEM_USER_FIELD_5,
            name: "User field 5",
            value_type: Real,
            display_mode: Visible,
            scopes: &["item"],
        },
        MappingCustomField {
            key: ITEM_USER_FIELD_6,
            name: "User field 6",
            value_type: Text,
            display_mode: Visible,
            scopes: &["item"],
        },
        MappingCustomField {
            key: ITEM_USER_FIELD_4,
            name: "User field 4",
            value_type: Boolean,
            display_mode: Visible,
            scopes: &["item"],
        },
        MappingCustomField {
            key: ITEM_USER_FIELD_7,
            name: "User field 7",
            value_type: Boolean,
            display_mode: Visible,
            scopes: &["item"],
        },
        // ===== name scopes (customer / supplier / patient): categories first,
        // then the name customs =====

        // name categories 1–6 — six independent OPTION dimensions
        // (`[name]category1_ID..category6_ID`). category1 is hierarchical (its
        // `name_category1*` level tables map via `parent_option_id`); 2–6 are flat.
        // Options are authored by `translations/name_category.rs` (central-only);
        // the name stores the chosen leaf id under each key. Shared by every name
        // role, so visible on all three name scopes — "customer", "supplier" and
        // "patient" — where patients are editable (the first editable OPTION).
        //
        // NOTE: `custom_field.key` is globally unique, so the name dimensions can't
        // reuse item's `category2`/`category3` keys — they are prefixed
        // `name_category*` (this is the JSONB key on the name record too).
        MappingCustomField {
            key: NAME_CATEGORY_1,
            name: "Category 1",
            value_type: Option,
            display_mode: Visible,
            scopes: &["customer", "supplier", "patient"],
        },
        MappingCustomField {
            key: NAME_CATEGORY_2,
            name: "Category 2",
            value_type: Option,
            display_mode: Visible,
            scopes: &["customer", "supplier", "patient"],
        },
        MappingCustomField {
            key: NAME_CATEGORY_3,
            name: "Category 3",
            value_type: Option,
            display_mode: Visible,
            scopes: &["customer", "supplier", "patient"],
        },
        MappingCustomField {
            key: NAME_CATEGORY_4,
            name: "Category 4",
            value_type: Option,
            display_mode: Visible,
            scopes: &["customer", "supplier", "patient"],
        },
        MappingCustomField {
            key: NAME_CATEGORY_5,
            name: "Category 5",
            value_type: Option,
            display_mode: Visible,
            scopes: &["customer", "supplier", "patient"],
        },
        MappingCustomField {
            key: NAME_CATEGORY_6,
            name: "Category 6",
            value_type: Option,
            display_mode: Visible,
            scopes: &["customer", "supplier", "patient"],
        },
        // name `[name]custom1/2/3` — 4D column names are mapped onto snake_case
        // slugs by the v5 name translator.
        MappingCustomField {
            key: NAME_CUSTOM_1,
            name: "Custom 1",
            value_type: Text,
            display_mode: Visible,
            scopes: &["customer", "supplier", "patient"],
        },
        MappingCustomField {
            key: NAME_CUSTOM_2,
            name: "Custom 2",
            value_type: Text,
            display_mode: Visible,
            scopes: &["customer", "supplier", "patient"],
        },
        MappingCustomField {
            key: NAME_CUSTOM_3,
            name: "Custom 3",
            value_type: Text,
            display_mode: Visible,
            scopes: &["customer", "supplier", "patient"],
        },
        // transaction categories — mSupply's `transaction_category` table holds
        // one flat pool of categories partitioned by a 3-char `type` matching the
        // transact type they apply to. Each OMS-supported type becomes its own
        // OPTION custom_field (one option set per type), scoped to the UI record kind
        // the invoice type renders as. Options are authored by
        // `translations/transaction_category.rs` (central-only); the invoice
        // stores the chosen id under the type's key, mapped to/from legacy
        // `transact.category_ID` by the invoice translator. `master_category_ID`
        // grouping is ignored for now (flat). OG types with no OMS UI surface
        // (sr repack, bu build, in inventory adjustment) are not mapped. Tender
        // categories ("te") are mapped further down, with the tender fields.
        MappingCustomField {
            key: INBOUND_SHIPMENT_CATEGORY,
            name: "Category",
            value_type: Option,
            display_mode: Prominent,
            scopes: &["inbound_shipment"],
        },
        MappingCustomField {
            key: OUTBOUND_SHIPMENT_CATEGORY,
            name: "Category",
            value_type: Option,
            display_mode: Prominent,
            scopes: &["outbound_shipment"],
        },
        MappingCustomField {
            key: PRESCRIPTION_CATEGORY,
            name: "Category",
            value_type: Option,
            display_mode: Prominent,
            scopes: &["prescription"],
        },
        MappingCustomField {
            key: SUPPLIER_RETURN_CATEGORY,
            name: "Category",
            value_type: Option,
            display_mode: Prominent,
            scopes: &["supplier_return"],
        },
        MappingCustomField {
            key: CUSTOMER_RETURN_CATEGORY,
            name: "Category",
            value_type: Option,
            display_mode: Prominent,
            scopes: &["customer_return"],
        },
        // OG's second prescription dimension — the "Prescriptions (2)" category
        // pool ("pi2"), shown on the OG prescription form as the Patient Type
        // dropdown and stored in `transact.category2_ID` (dispensary mode only).
        MappingCustomField {
            key: PRESCRIPTION_CATEGORY_2,
            name: "Patient type",
            value_type: Option,
            display_mode: Prominent,
            scopes: &["prescription"],
        },
        // purchase order `category_ID` and `user_field_1/2`, pushed back to OG.
        MappingCustomField {
            key: PURCHASE_ORDER_CATEGORY,
            name: "Category",
            value_type: Option,
            display_mode: Visible,
            scopes: &["purchase_order"],
        },
        MappingCustomField {
            key: PURCHASE_ORDER_USER_FIELD_1,
            name: "User field 1",
            value_type: Text,
            display_mode: Visible,
            scopes: &["purchase_order"],
        },
        MappingCustomField {
            key: PURCHASE_ORDER_USER_FIELD_2,
            name: "User field 2",
            value_type: Text,
            display_mode: Visible,
            scopes: &["purchase_order"],
        },
        // tender category — options are 4D's transaction categories of type "te",
        // authored by `translations/transaction_category.rs` (central-only).
        MappingCustomField {
            key: TENDER_CATEGORY,
            name: "Category",
            value_type: Option,
            display_mode: Visible,
            scopes: &["tender"],
        },
    ]
};

/// The `custom_fields` keys the OG→OMS import owns for a record kind — every
/// mapping custom_field seeded onto any of its scopes, which is by construction
/// every key its `build_legacy_*_custom_fields` can emit (a mapping definition
/// exists precisely because the import writes its key).
///
/// Takes a slice because a record kind's owned set isn't always one scope: names
/// span `customer`/`supplier`/`patient` and invoices one scope per invoice type,
/// while items are simply `["item"]`.
///
/// This is what a translator passes to `merge_legacy_custom_fields` as its owned
/// set, so the registry above stays the single list of OG-owned keys rather than
/// each translator keeping its own copy to drift out of step.
pub(crate) fn legacy_owned_keys_for_scopes(scopes: &[&str]) -> Vec<&'static str> {
    let mut keys: Vec<&'static str> = MAPPING_CUSTOM_FIELDS
        .iter()
        .filter(|def| def.scopes.iter().any(|seeded| scopes.contains(seeded)))
        .map(|def| def.key)
        .collect();
    // A definition seeded onto several of the scopes asked for (the name defs are
    // on all three name scopes) would otherwise appear once per scope.
    keys.sort_unstable();
    keys.dedup();
    keys
}

/// Seed the code-defined mapping custom_field definitions. **Central-server only** —
/// callers must gate on `CentralServerConfig::is_central_server()` and exclude
/// standalone central (`!is_standalone_central()`): standalone has no legacy
/// mSupply upstream, so the v5 import never runs and these definitions could only
/// ever be empty. Remotes receive these over v7; they must never seed their own
/// (see the custom_fields dev doc for why version-safety lives entirely in the v7
/// path).
///
/// Idempotent and change-aware: a row is only upserted when missing or when its
/// code-authoritative content differs, so steady-state runs add no changelog
/// churn. An existing row's `name` is preserved (it's owned by the mSupply
/// field-label sync once created), and the `custom_field_scope` mapping is only
/// created when **absent**, so a later display-mode edit (`display_mode`) is
/// preserved rather than reset here.
pub fn seed_central_mapping_custom_fields(
    connection: &StorageConnection,
) -> Result<(), RepositoryError> {
    let custom_field_repo = CustomFieldRowRepository::new(connection);
    let table_repo = CustomFieldScopeRowRepository::new(connection);

    for (index, def) in MAPPING_CUSTOM_FIELDS.iter().enumerate() {
        let existing = custom_field_repo.find_one_by_id(def.key)?;
        let custom_field = CustomFieldRow {
            id: def.key.to_string(),
            key: def.key.to_string(),
            // Code is the source of truth for key/value_type, but only the
            // *initial* name: once the row exists, the name is owned by the
            // mSupply field-label sync (`translations/legacy_field_labels.rs`)
            // and must survive re-seeds.
            name: existing
                .as_ref()
                .map_or_else(|| def.name.to_string(), |row| row.name.clone()),
            value_type: def.value_type.clone(),
            kind: CustomFieldKind::Legacy,
            deleted_datetime: None,
        };
        if existing.as_ref() != Some(&custom_field) {
            custom_field_repo.upsert_one(&custom_field)?;
        }

        // Fixed, evenly-spaced lexical rank from the list index: `"0100"`,
        // `"0200"`, … Zero-padded fixed width so the plain string compare matches
        // list order, and gapped so a future reorder UI can mint a key between two
        // neighbours (see `CustomFieldScopeRow::sort_order`). Reordering the list
        // above changes display order on the next central sync.
        let sort_order = format!("{:04}", (index + 1) * 100);

        for scope in def.scopes {
            let table_id = format!("{}__{}", def.key, scope);
            let existing_scope = table_repo.find_one_by_id(&table_id)?;
            let scope_row = CustomFieldScopeRow {
                id: table_id,
                custom_field_id: def.key.to_string(),
                scope: scope.to_string(),
                // `display_mode` is admin-owned once the row exists (a config
                // edit must survive re-seeds), so only default it on create.
                // `sort_order` is code-authoritative for legacy fields, so it is
                // (re)set here — this also backfills already-seeded centrals.
                display_mode: existing_scope
                    .as_ref()
                    .map_or_else(|| def.display_mode.clone(), |row| row.display_mode.clone()),
                sort_order: sort_order.clone(),
                // Legacy mapping fields are never withdrawn, so this is only
                // ever cleared — the sweep that sets it is builtin-only.
                deleted_datetime: None,
            };
            // Change-aware: only write when the row differs, so steady-state
            // re-seeds add no changelog churn.
            if existing_scope.as_ref() != Some(&scope_row) {
                table_repo.upsert_one(&scope_row)?;
            }
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use repository::{ChangelogRepository, mock::MockDataInserts, test_db::setup_all};

    #[actix_rt::test]
    async fn seeds_mapping_custom_fields_idempotently() {
        let (_, connection, _, _) = setup_all(
            "seed_central_mapping_custom_fields",
            MockDataInserts::none(),
        )
        .await;

        let custom_field_repo = CustomFieldRowRepository::new(&connection);
        let table_repo = CustomFieldScopeRowRepository::new(&connection);
        let changelog_repo = ChangelogRepository::new(&connection);

        // First run creates all definitions + table mappings.
        seed_central_mapping_custom_fields(&connection).unwrap();

        // Look up by hardcoded key, not the `keys` consts: these keys are a frozen
        // wire/storage contract once released, so the test must fail if a const is
        // ever changed (testing the const against itself would mask that).
        let name_1 = custom_field_repo
            .find_one_by_id("custom_1")
            .unwrap()
            .expect("missing custom_1");
        assert_eq!(
            name_1.id, name_1.key,
            "key is the id for legacy custom_fields"
        );
        assert_eq!(name_1.key, "custom_1");
        assert_eq!(name_1.kind, CustomFieldKind::Legacy);
        assert_eq!(name_1.value_type, CustomFieldValueType::Text);

        let item_5 = custom_field_repo
            .find_one_by_id("user_field_5")
            .unwrap()
            .expect("missing user_field_5");
        assert_eq!(item_5.value_type, CustomFieldValueType::Real);

        let trans_si = custom_field_repo
            .find_one_by_id("inbound_shipment_category")
            .unwrap()
            .expect("missing inbound_shipment_category");
        assert_eq!(trans_si.key, "inbound_shipment_category");
        assert_eq!(trans_si.value_type, CustomFieldValueType::Option);

        // 29 custom_fields: 3 name customs + 6 name categories + 7 item user fields
        // + 3 item categories (main + 2 & 3) + 6 transaction categories (5 typed
        // + the pi2 prescription "Patient type" dimension) + the purchase order
        // category and 2 user fields + the tender category.
        assert_eq!(custom_field_repo.find_all().unwrap().len(), 29);
        // 47 table mappings: the 3 name customs + 6 name categories map to all
        // three name scopes "customer", "supplier" and "patient" (9×3 = 27), the
        // 7 item fields + 3 item categories to "item" (10×1 = 10), the 6
        // transaction categories to one invoice scope each (6×1 = 6), the 3
        // purchase order fields to "purchase_order" (3×1 = 3), the tender
        // category to "tender" (1×1 = 1).
        assert_eq!(table_repo.find_all().unwrap().len(), 47);

        // The name customs are shared by patients (same definition, extra mapping).
        let patient_mapping = table_repo
            .find_one_by_id("custom_1__patient")
            .unwrap()
            .expect("missing custom_1__patient mapping");
        assert_eq!(patient_mapping.custom_field_id, "custom_1");
        assert_eq!(patient_mapping.scope, "patient");
        assert_eq!(
            patient_mapping.display_mode,
            CustomFieldDisplayMode::Visible
        );

        // sort_order ranks fields by their position in `MAPPING_CUSTOM_FIELDS`;
        // assert the resulting per-scope display order matches the intended order
        // (this is what changes when the list above is reordered).
        let order_for = |scope: &str| {
            let mut rows: Vec<_> = table_repo
                .find_all()
                .unwrap()
                .into_iter()
                .filter(|r| r.scope == scope)
                .collect();
            rows.sort_by(|a, b| a.sort_order.cmp(&b.sort_order));
            rows.into_iter()
                .map(|r| r.custom_field_id)
                .collect::<Vec<_>>()
        };

        // item scope: categories, then user fields in order 1, 2, 3, 5, 6, 4, 7.
        assert_eq!(
            order_for("item"),
            vec![
                "item_category_1",
                "item_category_2",
                "item_category_3",
                "user_field_1",
                "user_field_2",
                "user_field_3",
                "user_field_5",
                "user_field_6",
                "user_field_4",
                "user_field_7",
            ]
        );
        // name scopes: categories 1–6, then customs 1–3 (same on every name scope).
        assert_eq!(
            order_for("patient"),
            vec![
                "name_category_1",
                "name_category_2",
                "name_category_3",
                "name_category_4",
                "name_category_5",
                "name_category_6",
                "custom_1",
                "custom_2",
                "custom_3",
            ]
        );

        // A second run is a no-op: change-aware seeding must not write (and so
        // must not add changelog rows) when nothing has changed.
        let cursor_before = changelog_repo.max_cursor().unwrap();
        seed_central_mapping_custom_fields(&connection).unwrap();
        assert_eq!(changelog_repo.max_cursor().unwrap(), cursor_before);

        // A renamed custom_field (mSupply label sync / admin edit) must keep its
        // name across re-seeds — only key/value_type are code-authoritative.
        custom_field_repo
            .upsert_one(&CustomFieldRow {
                name: "ABC classification".to_string(),
                ..name_1.clone()
            })
            .unwrap();
        seed_central_mapping_custom_fields(&connection).unwrap();
        let renamed = custom_field_repo
            .find_one_by_id("custom_1")
            .unwrap()
            .unwrap();
        assert_eq!(
            renamed.name, "ABC classification",
            "seeder must not reset a synced name"
        );

        // A display-mode edit on a table mapping must be preserved across re-seeds.
        table_repo
            .upsert_one(&CustomFieldScopeRow {
                id: "custom_1__customer".to_string(),
                custom_field_id: "custom_1".to_string(),
                scope: "customer".to_string(),
                display_mode: CustomFieldDisplayMode::Hidden,
                ..Default::default()
            })
            .unwrap();
        seed_central_mapping_custom_fields(&connection).unwrap();
        let table_row = table_repo
            .find_one_by_id("custom_1__customer")
            .unwrap()
            .unwrap();
        assert_eq!(
            table_row.display_mode,
            CustomFieldDisplayMode::Hidden,
            "seeder must not reset display_mode"
        );
    }

    /// A category-bearing invoice type is wired up across four places the
    /// compiler can't tie together: the seeder entries here,
    /// `category_key_for_invoice_type`, `LEGACY_INVOICE_OWNED_KEYS`, and
    /// `invoice_custom_field_scope`. Shared `keys::` constants keep the key
    /// strings in step; this guards the rest — that every type appears in all
    /// four, and that the seeder's scope matches `invoice_custom_field_scope`.
    /// (The migration SQL backfill can't be reached, but shipped migrations are
    /// frozen so a new category-bearing type needs a new migration anyway.)
    #[test]
    fn transaction_category_mappings_stay_in_lock_step() {
        use crate::invoice::invoice_custom_field_scope;
        use crate::sync::translations::invoice::{
            LEGACY_INVOICE_OWNED_KEYS, category_key_for_invoice_type,
        };
        use repository::InvoiceType::*;

        let seeded: Vec<_> = MAPPING_CUSTOM_FIELDS
            .iter()
            .filter(|def| LEGACY_INVOICE_OWNED_KEYS.contains(&def.key))
            .collect();

        // Transaction categories are promoted to the invoice toolbar; lock that
        // in so a future seeder edit can't silently demote them.
        assert!(
            seeded
                .iter()
                .all(|def| def.display_mode == CustomFieldDisplayMode::Prominent),
            "every transaction category mapping must be Prominent"
        );

        // Every invoice type with a custom_fields scope has exactly one seeded
        // category custom_field whose key and scope match the translator's maps.
        let all_types = [
            OutboundShipment,
            InboundShipment,
            Prescription,
            InventoryAddition,
            InventoryReduction,
            Repack,
            SupplierReturn,
            CustomerReturn,
        ];
        let mut expected_keys = vec![keys::PRESCRIPTION_CATEGORY_2];
        for invoice_type in &all_types {
            let (key, scope) = (
                category_key_for_invoice_type(invoice_type),
                invoice_custom_field_scope(invoice_type),
            );
            assert_eq!(
                key.is_some(),
                scope.is_some(),
                "type {invoice_type:?}: category key and custom_fields scope must both exist or both not"
            );
            let (Some(key), Some(scope)) = (key, scope) else {
                continue;
            };
            expected_keys.push(key);
            let def = seeded
                .iter()
                .find(|def| def.key == key)
                .unwrap_or_else(|| panic!("no seeded custom_field for key {:?}", key));
            assert_eq!(
                def.scopes,
                &[scope],
                "seeded scope for {key:?} must match invoice_custom_field_scope"
            );
        }

        // The owned-keys list is exactly the seeded category keys (the per-type
        // keys + the pi2 prescription dimension), no more, no less.
        //
        // The list is now derived from this registry by scope, so comparing it back
        // against the registry would only restate its own definition. What still has
        // teeth is the other end: that the scope-derived set matches the keys
        // `category_key_for_invoice_type` actually writes. A category key whose
        // definition is seeded onto the wrong scope (or no scope) drops out of the
        // owned set and fails here.
        let mut owned: Vec<_> = LEGACY_INVOICE_OWNED_KEYS.to_vec();
        owned.sort_unstable();
        expected_keys.sort_unstable();
        assert_eq!(owned, expected_keys);
    }
}
