use super::{line::*, name_join::*, *};
use crate::{
    central_records::test_helpers::{changelog_mark, context, logged_since},
    master_list::program::{MasterListProgram, upsert_master_list_program_unchecked},
};
use repository::{
    ChangelogTableName, ItemRow, ItemRowRepository, ProgramRowRepository, RowActionType,
    mock::{MockDataInserts, mock_name_store_a},
};

fn essential() -> InsertMasterList {
    InsertMasterList {
        id: "eml".to_string(),
        name: "Essential medicines".to_string(),
        code: Some("EML".to_string()),
        description: Some("The list".to_string()),
        is_default_price_list: false,
        discount_percentage: Some(5.0),
    }
}

fn named(id: &str, name: &str) -> InsertMasterList {
    InsertMasterList {
        id: id.to_string(),
        name: name.to_string(),
        code: None,
        description: None,
        is_default_price_list: false,
        discount_percentage: None,
    }
}

#[actix_rt::test]
async fn a_new_master_list_is_saved_active_and_logged_for_sync() {
    let ctx = context(
        "central_records_master_list_insert",
        MockDataInserts::none(),
    )
    .await;
    let mark = changelog_mark(&ctx.connection);

    let saved = insert_master_list(&ctx, essential()).unwrap();

    let row = MasterListRow {
        id: "eml".to_string(),
        name: "Essential medicines".to_string(),
        code: "EML".to_string(),
        description: "The list".to_string(),
        is_active: true,
        is_default_price_list: false,
        discount_percentage: Some(5.0),
    };
    assert_eq!(
        saved,
        CentralMasterList {
            master_list: row.clone(),
            is_program: false,
            line_count: 0,
            name_count: 0,
        }
    );
    assert_eq!(
        MasterListRowRepository::new(&ctx.connection)
            .find_one_by_id("eml")
            .unwrap(),
        Some(row)
    );
    assert_eq!(
        logged_since(&ctx.connection, mark),
        [(
            ChangelogTableName::MasterList,
            "eml".to_string(),
            RowActionType::Upsert
        )]
    );
    assert_eq!(
        insert_master_list(&ctx, essential()),
        Err(SaveMasterListError::MasterListAlreadyExists)
    );
}

#[actix_rt::test]
async fn an_update_changes_only_what_it_is_given() {
    let ctx = context(
        "central_records_master_list_update",
        MockDataInserts::none(),
    )
    .await;
    insert_master_list(&ctx, essential()).unwrap();

    let renamed = update_master_list(
        &ctx,
        UpdateMasterList {
            id: "eml".to_string(),
            name: Some("Essentials".to_string()),
            ..Default::default()
        },
    )
    .unwrap()
    .master_list;
    assert_eq!(
        renamed,
        MasterListRow {
            name: "Essentials".to_string(),
            code: "EML".to_string(),
            description: "The list".to_string(),
            is_active: true,
            discount_percentage: Some(5.0),
            ..renamed.clone()
        }
    );

    let changed = update_master_list(
        &ctx,
        UpdateMasterList {
            id: "eml".to_string(),
            code: Some(String::new()),
            description: Some(String::new()),
            is_active: Some(false),
            is_default_price_list: Some(true),
            discount_percentage: Some(NullableUpdate { value: None }),
            ..Default::default()
        },
    )
    .unwrap()
    .master_list;
    assert_eq!(
        changed,
        MasterListRow {
            id: "eml".to_string(),
            name: "Essentials".to_string(),
            code: String::new(),
            description: String::new(),
            is_active: false,
            is_default_price_list: true,
            discount_percentage: None,
        }
    );

    assert_eq!(
        update_master_list(
            &ctx,
            UpdateMasterList {
                id: "missing".to_string(),
                ..Default::default()
            }
        ),
        Err(SaveMasterListError::MasterListDoesNotExist)
    );
}

#[actix_rt::test]
async fn the_import_rules_apply_and_a_refused_save_changes_nothing() {
    let ctx = context("central_records_master_list_rules", MockDataInserts::none()).await;
    insert_master_list(&ctx, essential()).unwrap();
    let mark = changelog_mark(&ctx.connection);

    for (input, error) in [
        (
            named("blank", " "),
            SaveMasterListError::Rule(UpsertMasterListError::NameRequired),
        ),
        (
            named("second", "Essential medicines"),
            SaveMasterListError::Rule(UpsertMasterListError::DuplicateName {
                other_id: "eml".to_string(),
            }),
        ),
        (
            InsertMasterList {
                code: Some("EML".to_string()),
                ..named("second", "Second")
            },
            SaveMasterListError::Rule(UpsertMasterListError::DuplicateCode {
                other_id: "eml".to_string(),
            }),
        ),
        (
            InsertMasterList {
                discount_percentage: Some(101.0),
                ..named("second", "Second")
            },
            SaveMasterListError::Rule(UpsertMasterListError::DiscountOutOfRange),
        ),
    ] {
        assert_eq!(insert_master_list(&ctx, input), Err(error));
    }
    assert_eq!(
        update_master_list(
            &ctx,
            UpdateMasterList {
                id: MISSING_PROGRAM.to_string(),
                name: Some("Mine".to_string()),
                ..Default::default()
            }
        ),
        Err(SaveMasterListError::Rule(UpsertMasterListError::Protected))
    );
    assert_eq!(
        master_lists(&ctx, MasterListsFilter::default())
            .unwrap()
            .len(),
        1
    );
    assert_eq!(logged_since(&ctx.connection, mark), []);
}

#[actix_rt::test]
async fn only_one_list_is_the_default_price_list() {
    let ctx = context(
        "central_records_master_list_default_price_list",
        MockDataInserts::none(),
    )
    .await;
    insert_master_list(
        &ctx,
        InsertMasterList {
            is_default_price_list: true,
            ..essential()
        },
    )
    .unwrap();
    let taken = || {
        Err(SaveMasterListError::DefaultPriceListTaken {
            other_id: "eml".to_string(),
        })
    };

    assert_eq!(
        insert_master_list(
            &ctx,
            InsertMasterList {
                is_default_price_list: true,
                ..named("prices", "Prices")
            }
        ),
        taken()
    );
    insert_master_list(&ctx, named("prices", "Prices")).unwrap();
    // An inactive default counts.
    update_master_list(
        &ctx,
        UpdateMasterList {
            id: "eml".to_string(),
            is_active: Some(false),
            ..Default::default()
        },
    )
    .unwrap();
    let make_default = || {
        update_master_list(
            &ctx,
            UpdateMasterList {
                id: "prices".to_string(),
                is_default_price_list: Some(true),
                ..Default::default()
            },
        )
    };
    assert_eq!(make_default(), taken());

    // Moved in two saves.
    update_master_list(
        &ctx,
        UpdateMasterList {
            id: "eml".to_string(),
            is_default_price_list: Some(false),
            ..Default::default()
        },
    )
    .unwrap();
    assert!(make_default().unwrap().master_list.is_default_price_list);

    // Lists that already break the rule stay editable.
    MasterListRowRepository::new(&ctx.connection)
        .upsert_one(&MasterListRow {
            is_default_price_list: true,
            ..MasterListRowRepository::new(&ctx.connection)
                .find_one_by_id("eml")
                .unwrap()
                .unwrap()
        })
        .unwrap();
    update_master_list(
        &ctx,
        UpdateMasterList {
            id: "eml".to_string(),
            description: Some("Still editable".to_string()),
            ..Default::default()
        },
    )
    .unwrap();
}

#[actix_rt::test]
async fn a_program_list_keeps_its_program_in_step() {
    let ctx = context(
        "central_records_master_list_program",
        MockDataInserts::none(),
    )
    .await;
    insert_master_list(&ctx, named("malaria", "Malaria")).unwrap();
    let program = MasterListProgram {
        is_program: true,
        is_immunisation: true,
        elmis_code: Some("MAL".to_string()),
    };
    let saved = MasterListRowRepository::new(&ctx.connection)
        .find_one_by_id("malaria")
        .unwrap()
        .unwrap();
    upsert_master_list_program_unchecked(&ctx.connection, &saved, &program).unwrap();
    insert_master_list(&ctx, named("plain", "Plain")).unwrap();
    let mark = changelog_mark(&ctx.connection);

    let renamed = update_master_list(
        &ctx,
        UpdateMasterList {
            id: "malaria".to_string(),
            name: Some("Malaria control".to_string()),
            ..Default::default()
        },
    )
    .unwrap();
    assert!(renamed.is_program);
    let program_row = || {
        ProgramRowRepository::new(&ctx.connection)
            .find_many_by_id(&["malaria".to_string()])
            .unwrap()
            .pop()
            .unwrap()
    };
    let renamed_program = program_row();
    assert_eq!(renamed_program.name, "Malaria control");
    // Its own fields are as they were.
    assert!(renamed_program.is_immunisation);
    assert_eq!(renamed_program.elmis_code, Some("MAL".to_string()));
    assert_eq!(
        logged_since(&ctx.connection, mark),
        [
            (
                ChangelogTableName::MasterList,
                "malaria".to_string(),
                RowActionType::Upsert
            ),
            (
                ChangelogTableName::Context,
                "malaria".to_string(),
                RowActionType::Upsert
            ),
            (
                ChangelogTableName::Program,
                "malaria".to_string(),
                RowActionType::Upsert
            ),
        ]
    );

    // Inactive, its program is deleted with it, but it's still a program's list.
    let inactive = update_master_list(
        &ctx,
        UpdateMasterList {
            id: "malaria".to_string(),
            is_active: Some(false),
            ..Default::default()
        },
    )
    .unwrap();
    assert!(inactive.is_program);
    assert!(program_row().deleted_datetime.is_some());

    // A list that isn't a program's gets none.
    let mark = changelog_mark(&ctx.connection);
    let plain = update_master_list(
        &ctx,
        UpdateMasterList {
            id: "plain".to_string(),
            name: Some("Still plain".to_string()),
            ..Default::default()
        },
    )
    .unwrap();
    assert!(!plain.is_program);
    assert_eq!(
        logged_since(&ctx.connection, mark),
        [(
            ChangelogTableName::MasterList,
            "plain".to_string(),
            RowActionType::Upsert
        )]
    );
}

#[actix_rt::test]
async fn master_lists_are_listed_by_name_with_their_counts_inactive_ones_too() {
    let ctx = context(
        "central_records_master_list_list",
        MockDataInserts::none().names().stores(),
    )
    .await;
    insert_master_list(&ctx, essential()).unwrap();
    insert_master_list(&ctx, named("clinic", "clinic list")).unwrap();
    insert_master_list(
        &ctx,
        InsertMasterList {
            code: Some("OLD".to_string()),
            ..named("old", "Archive")
        },
    )
    .unwrap();
    update_master_list(
        &ctx,
        UpdateMasterList {
            id: "old".to_string(),
            is_active: Some(false),
            ..Default::default()
        },
    )
    .unwrap();
    for id in ["paracetamol", "ibuprofen"] {
        ItemRowRepository::new(&ctx.connection)
            .upsert_one(&ItemRow {
                id: id.to_string(),
                code: id.to_uppercase(),
                name: id.to_string(),
                ..Default::default()
            })
            .unwrap();
        insert_master_list_line(
            &ctx,
            InsertMasterListLine {
                id: id.to_string(),
                master_list_id: "eml".to_string(),
                item_id: id.to_string(),
                price_per_unit: None,
            },
        )
        .unwrap();
    }
    insert_master_list_name_join(
        &ctx,
        InsertMasterListNameJoin {
            id: "join".to_string(),
            master_list_id: "eml".to_string(),
            name_id: mock_name_store_a().id,
        },
    )
    .unwrap();

    let listed = |filter: MasterListsFilter| -> Vec<(String, u32, u32)> {
        master_lists(&ctx, filter)
            .unwrap()
            .into_iter()
            .map(|list| (list.master_list.id, list.line_count, list.name_count))
            .collect()
    };
    let ids = |filter: MasterListsFilter| -> Vec<String> {
        listed(filter).into_iter().map(|(id, _, _)| id).collect()
    };

    // Not the placeholder the server keeps.
    assert_eq!(
        listed(MasterListsFilter::default()),
        [
            ("old".to_string(), 0, 0),
            ("clinic".to_string(), 0, 0),
            ("eml".to_string(), 2, 1),
        ]
    );
    assert_eq!(
        ids(MasterListsFilter {
            is_active: Some(true),
            ..Default::default()
        }),
        ["clinic", "eml"]
    );
    assert_eq!(
        ids(MasterListsFilter {
            is_active: Some(false),
            ..Default::default()
        }),
        ["old"]
    );
    // Name or code, in any letter case.
    assert_eq!(
        ids(MasterListsFilter {
            text: Some("CLINIC".to_string()),
            ..Default::default()
        }),
        ["clinic"]
    );
    assert_eq!(
        ids(MasterListsFilter {
            text: Some("old".to_string()),
            ..Default::default()
        }),
        ["old"]
    );

    let one = master_list(&ctx, "eml").unwrap().unwrap();
    assert_eq!((one.line_count, one.name_count), (2, 1));
    assert_eq!(master_list(&ctx, "missing").unwrap(), None);
    assert_eq!(master_list(&ctx, MISSING_PROGRAM).unwrap(), None);
}
