//! Which supplier each HSH organisation is, by the HSH organisation id linked to it in legacy
//! mSupply (spec/procurement/hsh/rules.md § Linking suppliers to HSH).

use std::collections::HashMap;

use repository::{NameRow, NameRowRepository, RepositoryError, StorageConnection};

/// The live suppliers linked to each of the given HSH organisations, by organisation id. An
/// organisation missing from the map has no supplier linked to it. One with two or more is
/// linked to several suppliers, which need merging in legacy mSupply. Suppliers merged away
/// don't count.
pub fn suppliers_by_hsh_id(
    connection: &StorageConnection,
    hsh_ids: &[String],
) -> Result<HashMap<String, Vec<NameRow>>, RepositoryError> {
    let mut suppliers: HashMap<String, Vec<NameRow>> = HashMap::new();
    for supplier in NameRowRepository::new(connection).find_live_suppliers_by_hsh_ids(hsh_ids)? {
        if let Some(hsh_id) = supplier.hsh_id.clone() {
            suppliers.entry(hsh_id).or_default().push(supplier);
        }
    }
    Ok(suppliers)
}

#[cfg(test)]
mod test {
    use repository::{
        NameLinkRow, NameLinkRowRepository, NameRow, NameRowRepository, mock::MockDataInserts,
        test_db::setup_all,
    };

    use super::suppliers_by_hsh_id;

    #[actix_rt::test]
    async fn hsh_organisations_match_live_suppliers() {
        let (_, connection, _, _) = setup_all(
            "hsh_organisations_match_live_suppliers",
            MockDataInserts::none(),
        )
        .await;
        let names = NameRowRepository::new(&connection);
        let supplier = |id: &str, hsh_id: &str| NameRow {
            id: id.to_string(),
            name: id.to_string(),
            code: id.to_string(),
            is_supplier: true,
            hsh_id: Some(hsh_id.to_string()),
            ..Default::default()
        };

        names.upsert_one(&supplier("linked", "org_1")).unwrap();
        // Merged away: legacy mSupply deleted it, or the merge repointed its link
        names
            .upsert_one(&NameRow {
                deleted_datetime: Some(chrono::Utc::now().naive_utc()),
                ..supplier("deleted", "org_1")
            })
            .unwrap();
        names.upsert_one(&supplier("repointed", "org_1")).unwrap();
        NameLinkRowRepository::new(&connection)
            .upsert_one(&NameLinkRow {
                id: "repointed".to_string(),
                name_id: "linked".to_string(),
            })
            .unwrap();
        // Not a supplier
        names
            .upsert_one(&NameRow {
                is_supplier: false,
                ..supplier("customer", "org_2")
            })
            .unwrap();
        // Two suppliers linked to one organisation
        names.upsert_one(&supplier("first", "org_3")).unwrap();
        names.upsert_one(&supplier("second", "org_3")).unwrap();
        // Linked to an organisation not asked about
        names.upsert_one(&supplier("other", "org_4")).unwrap();

        let ids = ["org_1", "org_2", "org_3", "org_5"].map(str::to_string);
        let matched = suppliers_by_hsh_id(&connection, &ids).unwrap();
        let matched_ids = |hsh_id: &str| {
            matched
                .get(hsh_id)
                .map(|suppliers| suppliers.iter().map(|s| s.id.as_str()).collect::<Vec<_>>())
        };
        assert_eq!(matched_ids("org_1"), Some(vec!["linked"]));
        assert_eq!(matched_ids("org_2"), None);
        assert_eq!(matched_ids("org_3"), Some(vec!["first", "second"]));
        assert_eq!(matched_ids("org_5"), None);
        assert_eq!(matched.len(), 2);
    }
}
