use crate::{
    NullableUpdate,
    diagnosis::{
        DeleteDiagnosisError, UpsertDiagnosisError, delete_diagnosis as delete, diagnosis_errors,
        upsert_diagnosis_unchecked,
    },
    nullable_update,
    service_provider::ServiceContext,
};
use chrono::NaiveDate;
use repository::{
    DiagnosisRow, DiagnosisRowRepository, DiagnosisUser, RepositoryError, StorageConnection,
};

pub struct InsertDiagnosis {
    pub id: String,
    pub code: String,
    pub description: String,
    pub notes: Option<String>,
    /// The last day it can be chosen; none for no end.
    pub valid_till: Option<NaiveDate>,
}

/// `None` keeps the saved value.
#[derive(Default)]
pub struct UpdateDiagnosis {
    pub id: String,
    pub code: Option<String>,
    pub description: Option<String>,
    pub notes: Option<NullableUpdate<String>>,
    /// A diagnosis is made inactive by giving it a date in the past.
    pub valid_till: Option<NullableUpdate<NaiveDate>>,
}

#[derive(Debug, PartialEq)]
pub enum SaveDiagnosisError {
    DiagnosisAlreadyExists,
    DiagnosisDoesNotExist,
    /// The first rule the diagnosis breaks, in the order `diagnosis_errors` checks them.
    Rule(UpsertDiagnosisError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveDiagnosisError {
    fn from(error: RepositoryError) -> Self {
        SaveDiagnosisError::DatabaseError(error)
    }
}

#[derive(Debug, PartialEq)]
pub enum RemoveDiagnosisError {
    DiagnosisDoesNotExist,
    /// The first kind of record found that refers to it. It can be ended with `valid_till`
    /// instead.
    InUse(DiagnosisUser),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for RemoveDiagnosisError {
    fn from(error: RepositoryError) -> Self {
        RemoveDiagnosisError::DatabaseError(error)
    }
}

/// Every diagnosis, past its `valid_till` or not, by code.
pub fn diagnoses(ctx: &ServiceContext) -> Result<Vec<DiagnosisRow>, RepositoryError> {
    let mut diagnoses = DiagnosisRowRepository::new(&ctx.connection).find_all()?;
    diagnoses.sort_by(|a, b| (&a.code, &a.id).cmp(&(&b.code, &b.id)));
    Ok(diagnoses)
}

pub fn insert_diagnosis(
    ctx: &ServiceContext,
    input: InsertDiagnosis,
) -> Result<DiagnosisRow, SaveDiagnosisError> {
    ctx.connection
        .transaction_sync(|connection| {
            if DiagnosisRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveDiagnosisError::DiagnosisAlreadyExists);
            }
            let InsertDiagnosis {
                id,
                code,
                description,
                notes,
                valid_till,
            } = input;
            save(
                connection,
                DiagnosisRow {
                    id,
                    code,
                    description,
                    notes,
                    valid_till,
                },
            )
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_diagnosis(
    ctx: &ServiceContext,
    input: UpdateDiagnosis,
) -> Result<DiagnosisRow, SaveDiagnosisError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) = DiagnosisRowRepository::new(connection).find_one_by_id(&input.id)?
            else {
                return Err(SaveDiagnosisError::DiagnosisDoesNotExist);
            };
            let UpdateDiagnosis {
                id: _,
                code,
                description,
                notes,
                valid_till,
            } = input;
            let row = DiagnosisRow {
                code: code.unwrap_or(saved.code),
                description: description.unwrap_or(saved.description),
                notes: nullable_update(&notes, saved.notes),
                valid_till: nullable_update(&valid_till, saved.valid_till),
                id: saved.id,
            };
            save(connection, row)
        })
        .map_err(|error| error.to_inner_error())
}

/// Refused while a prescription or prescription request refers to it. Returns the id.
pub fn delete_diagnosis(ctx: &ServiceContext, id: &str) -> Result<String, RemoveDiagnosisError> {
    ctx.connection
        .transaction_sync(|connection| {
            if DiagnosisRowRepository::new(connection)
                .find_one_by_id(id)?
                .is_none()
            {
                return Err(RemoveDiagnosisError::DiagnosisDoesNotExist);
            }
            delete(connection, id).map_err(|error| match error {
                DeleteDiagnosisError::InUse(user) => RemoveDiagnosisError::InUse(user),
                DeleteDiagnosisError::DatabaseError(error) => {
                    RemoveDiagnosisError::DatabaseError(error)
                }
            })?;
            Ok(id.to_string())
        })
        .map_err(|error| error.to_inner_error())
}

fn save(
    connection: &StorageConnection,
    row: DiagnosisRow,
) -> Result<DiagnosisRow, SaveDiagnosisError> {
    if let Some(error) = diagnosis_errors(connection, &row)?.into_iter().next() {
        return Err(SaveDiagnosisError::Rule(error));
    }
    upsert_diagnosis_unchecked(connection, &row)?;
    Ok(row)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::test_helpers::{changelog_mark, context, logged_since};
    use repository::{
        ChangelogTableName, InvoiceRow, InvoiceRowRepository, RowActionType,
        mock::{MockDataInserts, mock_outbound_shipment_a},
    };

    fn malaria() -> InsertDiagnosis {
        InsertDiagnosis {
            id: "b54".to_string(),
            code: "B54".to_string(),
            description: "Malaria".to_string(),
            notes: Some("Unspecified".to_string()),
            valid_till: None,
        }
    }

    #[actix_rt::test]
    async fn a_new_diagnosis_is_saved_and_logged_for_sync() {
        let ctx = context("central_records_diagnosis_insert", MockDataInserts::none()).await;
        let mark = changelog_mark(&ctx.connection);

        let diagnosis = insert_diagnosis(&ctx, malaria()).unwrap();

        assert_eq!(
            diagnosis,
            DiagnosisRow {
                id: "b54".to_string(),
                code: "B54".to_string(),
                description: "Malaria".to_string(),
                notes: Some("Unspecified".to_string()),
                valid_till: None,
            }
        );
        assert_eq!(
            DiagnosisRowRepository::new(&ctx.connection)
                .find_one_by_id("b54")
                .unwrap(),
            Some(diagnosis)
        );
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::Diagnosis,
                "b54".to_string(),
                RowActionType::Upsert
            )]
        );
        assert_eq!(
            insert_diagnosis(&ctx, malaria()),
            Err(SaveDiagnosisError::DiagnosisAlreadyExists)
        );
    }

    #[actix_rt::test]
    async fn an_update_changes_only_what_it_is_given() {
        let ctx = context("central_records_diagnosis_update", MockDataInserts::none()).await;
        insert_diagnosis(&ctx, malaria()).unwrap();
        let ended = NaiveDate::from_ymd_opt(2026, 1, 1).unwrap();

        let changed = update_diagnosis(
            &ctx,
            UpdateDiagnosis {
                id: "b54".to_string(),
                notes: Some(NullableUpdate { value: None }),
                valid_till: Some(NullableUpdate { value: Some(ended) }),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(changed.code, "B54");
        assert_eq!(changed.description, "Malaria");
        assert_eq!(changed.notes, None);
        assert_eq!(changed.valid_till, Some(ended));

        assert_eq!(
            update_diagnosis(
                &ctx,
                UpdateDiagnosis {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveDiagnosisError::DiagnosisDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn the_rules_apply_and_a_refused_save_changes_nothing() {
        let ctx = context("central_records_diagnosis_rules", MockDataInserts::none()).await;
        insert_diagnosis(&ctx, malaria()).unwrap();
        let mark = changelog_mark(&ctx.connection);

        for (input, error) in [
            (
                InsertDiagnosis {
                    id: "a".to_string(),
                    code: " ".to_string(),
                    ..malaria()
                },
                UpsertDiagnosisError::CodeRequired,
            ),
            (
                InsertDiagnosis {
                    id: "a".to_string(),
                    code: "A01".to_string(),
                    description: "".to_string(),
                    ..malaria()
                },
                UpsertDiagnosisError::DescriptionRequired,
            ),
            (
                InsertDiagnosis {
                    id: "a".to_string(),
                    ..malaria()
                },
                UpsertDiagnosisError::DuplicateCode {
                    other_id: "b54".to_string(),
                },
            ),
        ] {
            assert_eq!(
                insert_diagnosis(&ctx, input),
                Err(SaveDiagnosisError::Rule(error))
            );
        }
        assert_eq!(diagnoses(&ctx).unwrap().len(), 1);
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }

    #[actix_rt::test]
    async fn a_diagnosis_is_deleted_unless_a_prescription_refers_to_it() {
        let ctx = context("central_records_diagnosis_delete", MockDataInserts::all()).await;
        insert_diagnosis(&ctx, malaria()).unwrap();
        insert_diagnosis(
            &ctx,
            InsertDiagnosis {
                id: "a01".to_string(),
                code: "A01".to_string(),
                ..malaria()
            },
        )
        .unwrap();
        InvoiceRowRepository::new(&ctx.connection)
            .upsert_one(&InvoiceRow {
                diagnosis_id: Some("b54".to_string()),
                ..mock_outbound_shipment_a()
            })
            .unwrap();
        let mark = changelog_mark(&ctx.connection);

        assert_eq!(
            delete_diagnosis(&ctx, "b54"),
            Err(RemoveDiagnosisError::InUse(DiagnosisUser::Invoice))
        );
        assert_eq!(
            delete_diagnosis(&ctx, "missing"),
            Err(RemoveDiagnosisError::DiagnosisDoesNotExist)
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);

        assert_eq!(delete_diagnosis(&ctx, "a01"), Ok("a01".to_string()));
        let codes: Vec<String> = diagnoses(&ctx)
            .unwrap()
            .into_iter()
            .map(|diagnosis| diagnosis.code)
            .collect();
        assert!(codes.contains(&"B54".to_string()));
        assert!(!codes.contains(&"A01".to_string()));
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::Diagnosis,
                "a01".to_string(),
                RowActionType::Delete
            )]
        );
    }
}
