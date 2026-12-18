use crate::{
    abbreviation::{UpsertAbbreviationError, abbreviation_errors, upsert_abbreviation_unchecked},
    service_provider::ServiceContext,
};
use repository::{AbbreviationRow, AbbreviationRowRepository, RepositoryError, StorageConnection};

pub struct InsertAbbreviation {
    pub id: String,
    pub text: String,
    pub expansion: String,
}

/// `None` keeps the saved value.
#[derive(Default)]
pub struct UpdateAbbreviation {
    pub id: String,
    pub text: Option<String>,
    pub expansion: Option<String>,
}

#[derive(Debug, PartialEq)]
pub enum SaveAbbreviationError {
    AbbreviationAlreadyExists,
    AbbreviationDoesNotExist,
    /// The first rule the abbreviation breaks, in the order `abbreviation_errors` checks them.
    Rule(UpsertAbbreviationError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveAbbreviationError {
    fn from(error: RepositoryError) -> Self {
        SaveAbbreviationError::DatabaseError(error)
    }
}

#[derive(Debug, PartialEq)]
pub enum DeleteAbbreviationError {
    AbbreviationDoesNotExist,
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for DeleteAbbreviationError {
    fn from(error: RepositoryError) -> Self {
        DeleteAbbreviationError::DatabaseError(error)
    }
}

/// Every abbreviation, by text.
pub fn abbreviations(ctx: &ServiceContext) -> Result<Vec<AbbreviationRow>, RepositoryError> {
    let mut abbreviations = AbbreviationRowRepository::new(&ctx.connection).find_all()?;
    abbreviations
        .sort_by(|a, b| (a.text.to_lowercase(), &a.id).cmp(&(b.text.to_lowercase(), &b.id)));
    Ok(abbreviations)
}

pub fn insert_abbreviation(
    ctx: &ServiceContext,
    input: InsertAbbreviation,
) -> Result<AbbreviationRow, SaveAbbreviationError> {
    ctx.connection
        .transaction_sync(|connection| {
            if AbbreviationRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveAbbreviationError::AbbreviationAlreadyExists);
            }
            let InsertAbbreviation {
                id,
                text,
                expansion,
            } = input;
            save(
                connection,
                AbbreviationRow {
                    id,
                    text,
                    expansion,
                },
            )
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_abbreviation(
    ctx: &ServiceContext,
    input: UpdateAbbreviation,
) -> Result<AbbreviationRow, SaveAbbreviationError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) =
                AbbreviationRowRepository::new(connection).find_one_by_id(&input.id)?
            else {
                return Err(SaveAbbreviationError::AbbreviationDoesNotExist);
            };
            let UpdateAbbreviation {
                id: _,
                text,
                expansion,
            } = input;
            let row = AbbreviationRow {
                text: text.unwrap_or(saved.text),
                expansion: expansion.unwrap_or(saved.expansion),
                id: saved.id,
            };
            save(connection, row)
        })
        .map_err(|error| error.to_inner_error())
}

/// Nothing refers to an abbreviation by id (directions hold the expanded text), so it's deleted
/// outright. Returns the id.
pub fn delete_abbreviation(
    ctx: &ServiceContext,
    id: &str,
) -> Result<String, DeleteAbbreviationError> {
    ctx.connection
        .transaction_sync(|connection| {
            let repo = AbbreviationRowRepository::new(connection);
            if repo.find_one_by_id(id)?.is_none() {
                return Err(DeleteAbbreviationError::AbbreviationDoesNotExist);
            }
            repo.delete(id)?;
            Ok(id.to_string())
        })
        .map_err(|error| error.to_inner_error())
}

fn save(
    connection: &StorageConnection,
    row: AbbreviationRow,
) -> Result<AbbreviationRow, SaveAbbreviationError> {
    if let Some(error) = abbreviation_errors(connection, &row)?.into_iter().next() {
        return Err(SaveAbbreviationError::Rule(error));
    }
    upsert_abbreviation_unchecked(connection, &row)?;
    Ok(row)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::test_helpers::{changelog_mark, context, logged_since};
    use repository::{ChangelogTableName, RowActionType, mock::MockDataInserts};

    fn bd() -> InsertAbbreviation {
        InsertAbbreviation {
            id: "bd".to_string(),
            text: "bd".to_string(),
            expansion: "twice a day".to_string(),
        }
    }

    #[actix_rt::test]
    async fn a_new_abbreviation_is_saved_and_logged_for_sync() {
        let ctx = context(
            "central_records_abbreviation_insert",
            MockDataInserts::none(),
        )
        .await;
        let mark = changelog_mark(&ctx.connection);

        let abbreviation = insert_abbreviation(&ctx, bd()).unwrap();

        assert_eq!(
            abbreviation,
            AbbreviationRow {
                id: "bd".to_string(),
                text: "bd".to_string(),
                expansion: "twice a day".to_string(),
            }
        );
        assert_eq!(
            AbbreviationRowRepository::new(&ctx.connection)
                .find_one_by_id("bd")
                .unwrap(),
            Some(abbreviation)
        );
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::Abbreviation,
                "bd".to_string(),
                RowActionType::Upsert
            )]
        );
        assert_eq!(
            insert_abbreviation(&ctx, bd()),
            Err(SaveAbbreviationError::AbbreviationAlreadyExists)
        );
    }

    #[actix_rt::test]
    async fn an_update_changes_only_what_it_is_given() {
        let ctx = context(
            "central_records_abbreviation_update",
            MockDataInserts::none(),
        )
        .await;
        insert_abbreviation(&ctx, bd()).unwrap();

        let changed = update_abbreviation(
            &ctx,
            UpdateAbbreviation {
                id: "bd".to_string(),
                expansion: Some("two times a day".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(changed.text, "bd");
        assert_eq!(changed.expansion, "two times a day");

        assert_eq!(
            update_abbreviation(
                &ctx,
                UpdateAbbreviation {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveAbbreviationError::AbbreviationDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn the_rules_apply_and_a_refused_save_changes_nothing() {
        let ctx = context(
            "central_records_abbreviation_rules",
            MockDataInserts::none(),
        )
        .await;
        insert_abbreviation(&ctx, bd()).unwrap();
        let mark = changelog_mark(&ctx.connection);

        for (input, error) in [
            (
                InsertAbbreviation {
                    id: "a".to_string(),
                    text: " ".to_string(),
                    ..bd()
                },
                UpsertAbbreviationError::TextRequired,
            ),
            (
                InsertAbbreviation {
                    id: "a".to_string(),
                    text: "tds".to_string(),
                    expansion: "".to_string(),
                },
                UpsertAbbreviationError::ExpansionRequired,
            ),
            (
                InsertAbbreviation {
                    id: "a".to_string(),
                    text: "BD".to_string(),
                    ..bd()
                },
                UpsertAbbreviationError::DuplicateText {
                    other_id: "bd".to_string(),
                },
            ),
        ] {
            assert_eq!(
                insert_abbreviation(&ctx, input),
                Err(SaveAbbreviationError::Rule(error))
            );
        }
        assert_eq!(abbreviations(&ctx).unwrap().len(), 1);
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }

    #[actix_rt::test]
    async fn abbreviations_are_listed_by_text_and_deleted_outright() {
        let ctx = context(
            "central_records_abbreviation_delete",
            MockDataInserts::none(),
        )
        .await;
        for (id, text) in [("tds", "tds"), ("bd", "BD"), ("ac", "ac")] {
            insert_abbreviation(
                &ctx,
                InsertAbbreviation {
                    id: id.to_string(),
                    text: text.to_string(),
                    expansion: "x".to_string(),
                },
            )
            .unwrap();
        }
        let ids = |ctx: &ServiceContext| -> Vec<String> {
            abbreviations(ctx)
                .unwrap()
                .into_iter()
                .map(|abbreviation| abbreviation.id)
                .collect()
        };
        assert_eq!(ids(&ctx), vec!["ac", "bd", "tds"]);
        let mark = changelog_mark(&ctx.connection);

        assert_eq!(delete_abbreviation(&ctx, "bd"), Ok("bd".to_string()));
        assert_eq!(
            delete_abbreviation(&ctx, "bd"),
            Err(DeleteAbbreviationError::AbbreviationDoesNotExist)
        );
        assert_eq!(ids(&ctx), vec!["ac", "tds"]);
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::Abbreviation,
                "bd".to_string(),
                RowActionType::Delete
            )]
        );
    }
}
