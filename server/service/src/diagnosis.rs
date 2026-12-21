use crate::record_key::{KeyCase, other_with_key};
use repository::{
    DiagnosisRow, DiagnosisRowRepository, DiagnosisUser, RepositoryError, StorageConnection,
    StorageConnectionManager,
    diagnosis::{Diagnosis, DiagnosisFilter, DiagnosisRepository},
};

pub fn get_all_active_diagnoses(
    connection_manager: &StorageConnectionManager,
) -> Result<Vec<Diagnosis>, RepositoryError> {
    let connection = connection_manager.connection()?;
    let repository = DiagnosisRepository::new(&connection);

    let rows = repository.query_by_filter(DiagnosisFilter::new().is_active(true))?;

    Ok(rows)
}

#[derive(Debug, PartialEq)]
pub enum UpsertDiagnosisError {
    CodeRequired,
    DescriptionRequired,
    /// Another diagnosis has the code, which would make lookups by code ambiguous.
    DuplicateCode {
        other_id: String,
    },
}

#[derive(Debug, PartialEq)]
pub enum DeleteDiagnosisError {
    /// The first kind of record found that refers to it. It can be made inactive with
    /// `valid_till` instead.
    InUse(DiagnosisUser),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for DeleteDiagnosisError {
    fn from(error: RepositoryError) -> Self {
        DeleteDiagnosisError::DatabaseError(error)
    }
}

/// Adds or updates one diagnosis, which `diagnosis_errors` has passed.
pub fn upsert_diagnosis_unchecked(
    connection: &StorageConnection,
    row: &DiagnosisRow,
) -> Result<(), RepositoryError> {
    DiagnosisRowRepository::new(connection).upsert_one(row)
}

/// Refused while a prescription or prescription request refers to it. Joins the caller's
/// transaction when there is one.
pub fn delete_diagnosis(
    connection: &StorageConnection,
    id: &str,
) -> Result<(), DeleteDiagnosisError> {
    connection
        .transaction_sync(|connection| -> Result<(), DeleteDiagnosisError> {
            let repo = DiagnosisRowRepository::new(connection);
            if let Some(user) = repo.used_by(id)? {
                return Err(DeleteDiagnosisError::InUse(user));
            }
            repo.delete(id)?;
            Ok(())
        })
        .map_err(|error| error.to_inner_error())
}

/// Every rule `row` breaks. Codes are unique among all diagnoses, current or not, and letter
/// case counts. Diagnoses that already share a code stay editable.
pub fn diagnosis_errors(
    connection: &StorageConnection,
    row: &DiagnosisRow,
) -> Result<Vec<UpsertDiagnosisError>, RepositoryError> {
    let mut errors = Vec::new();
    if row.code.trim().is_empty() {
        errors.push(UpsertDiagnosisError::CodeRequired);
    }
    if row.description.trim().is_empty() {
        errors.push(UpsertDiagnosisError::DescriptionRequired);
    }

    let repo = DiagnosisRowRepository::new(connection);
    let saved = repo.find_one_by_id(&row.id)?;
    if let Some(other) = other_with_key(
        saved.as_ref().map(|saved| saved.code.as_str()),
        &row.id,
        &row.code,
        KeyCase::Exact,
        |code| repo.find_by_trimmed_code(code),
        |other| &other.id,
    )? {
        errors.push(UpsertDiagnosisError::DuplicateCode { other_id: other.id });
    }
    Ok(errors)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::save_checked;
    use repository::{
        InvoiceRow, InvoiceRowRepository,
        mock::{MockDataInserts, mock_outbound_shipment_a},
        test_db::setup_all,
    };

    fn save(
        connection: &StorageConnection,
        row: &DiagnosisRow,
    ) -> Result<(), Vec<UpsertDiagnosisError>> {
        save_checked(diagnosis_errors(connection, row), || {
            upsert_diagnosis_unchecked(connection, row)
        })
    }

    fn diagnosis(id: &str, code: &str) -> DiagnosisRow {
        DiagnosisRow {
            id: id.to_string(),
            code: code.to_string(),
            description: "Malaria".to_string(),
            notes: None,
            valid_till: None,
        }
    }

    #[actix_rt::test]
    async fn code_and_description_are_required() {
        let (_, connection, _, _) =
            setup_all("upsert_diagnosis_required", MockDataInserts::none()).await;

        assert_eq!(
            save(
                &connection,
                &DiagnosisRow {
                    description: " ".to_string(),
                    ..diagnosis("a", "")
                }
            ),
            Err(vec![
                UpsertDiagnosisError::CodeRequired,
                UpsertDiagnosisError::DescriptionRequired
            ])
        );
    }

    #[actix_rt::test]
    async fn a_diagnosis_cannot_take_another_ones_code() {
        let (_, connection, _, _) =
            setup_all("upsert_diagnosis_duplicate", MockDataInserts::none()).await;
        let duplicate = || {
            Err(vec![UpsertDiagnosisError::DuplicateCode {
                other_id: "b54".to_string(),
            }])
        };
        save(&connection, &diagnosis("b54", "B54")).unwrap();
        save(&connection, &diagnosis("a01", "A01")).unwrap();

        assert_eq!(save(&connection, &diagnosis("new", " B54 ")), duplicate());
        assert_eq!(save(&connection, &diagnosis("a01", "B54")), duplicate());
        // Letter case counts, as for codes.
        save(&connection, &diagnosis("new", "b54")).unwrap();
    }

    #[actix_rt::test]
    async fn a_diagnosis_on_a_prescription_is_not_deleted() {
        let (_, connection, _, _) =
            setup_all("delete_diagnosis_in_use", MockDataInserts::all()).await;
        save(&connection, &diagnosis("b54", "B54")).unwrap();
        save(&connection, &diagnosis("unused", "A01")).unwrap();
        InvoiceRowRepository::new(&connection)
            .upsert_one(&InvoiceRow {
                diagnosis_id: Some("b54".to_string()),
                ..mock_outbound_shipment_a()
            })
            .unwrap();
        let repo = DiagnosisRowRepository::new(&connection);

        assert_eq!(
            delete_diagnosis(&connection, "b54"),
            Err(DeleteDiagnosisError::InUse(DiagnosisUser::Invoice))
        );
        assert!(repo.find_one_by_id("b54").unwrap().is_some());

        delete_diagnosis(&connection, "unused").unwrap();
        assert_eq!(repo.find_one_by_id("unused").unwrap(), None);
    }
}
