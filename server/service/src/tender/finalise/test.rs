use chrono::Utc;
use repository::{
    ActivityLogType, TenderFinaliseReason, TenderRowRepository, TenderStatus,
    mock::{MockDataInserts, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};
use serde_json::{Value, json};
use strum::IntoEnumIterator;

use crate::{
    service_provider::ServiceProvider,
    tender::{
        FinaliseTenderError, FinaliseTenderInput, finalise_reasons_for_status,
        test_util::{tender_logs, tender_row},
    },
};

fn finalise(
    id: &str,
    reason: Option<TenderFinaliseReason>,
    comment: Option<&str>,
) -> FinaliseTenderInput {
    FinaliseTenderInput {
        id: id.to_string(),
        reason,
        comment: comment.map(str::to_string),
    }
}

const ACTIVE_STATUSES: [TenderStatus; 6] = [
    TenderStatus::Planning,
    TenderStatus::Confirmed,
    TenderStatus::Advertised,
    TenderStatus::ResponsesReceived,
    TenderStatus::Evaluation,
    TenderStatus::NegotiationAndAward,
];

#[actix_rt::test]
async fn finalise_tender_from_each_status() {
    let (_, connection, connection_manager, _) =
        setup_all("finalise_tender_from_each_status", MockDataInserts::all()).await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = service_provider.tender_service;
    let repo = TenderRowRepository::new(&connection);

    let expected_reasons = |status| {
        use TenderFinaliseReason::*;
        match status {
            TenderStatus::Planning | TenderStatus::Confirmed => vec![DidNotProgress, Other],
            TenderStatus::Advertised => vec![Withdrawn, NoQuotesReceived, Other],
            TenderStatus::ResponsesReceived | TenderStatus::Evaluation => {
                vec![NoAcceptableQuotesReceived, Other]
            }
            TenderStatus::NegotiationAndAward => {
                vec![NoFurtherOrdersToBeMade, SupplyTermEnded, Other]
            }
            TenderStatus::Finalised => vec![],
        }
    };

    for (index, status) in ACTIVE_STATUSES.into_iter().enumerate() {
        assert_eq!(
            finalise_reasons_for_status(status),
            expected_reasons(status)
        );

        // covers: OMS-REG-PRCM-08.11
        for reason in
            TenderFinaliseReason::iter().filter(|reason| !expected_reasons(status).contains(reason))
        {
            let id = format!("not_fitting_{index}_{reason}");
            repo.upsert_one(&tender_row(&id, 100 + index as i64, status))
                .unwrap();
            assert_eq!(
                service.finalise_tender(
                    &context,
                    &mock_store_a().id,
                    finalise(&id, Some(reason), None)
                ),
                Err(FinaliseTenderError::ReasonNotAllowedAtStatus),
                "{reason:?} at {status:?}"
            );
        }

        // covers: OMS-REG-PRCM-02.10
        // covers: OMS-REG-PRCM-02.14
        // covers: OMS-REG-PRCM-08.2
        // covers: OMS-REG-PRCM-08.3
        for reason in expected_reasons(status) {
            let id = format!("tender_{index}_{reason}");
            let tender = tender_row(&id, index as i64 + 1, status);
            repo.upsert_one(&tender).unwrap();
            let before = Utc::now().naive_utc();
            let finalised = service
                .finalise_tender(
                    &context,
                    &mock_store_a().id,
                    finalise(&id, Some(reason), Some("Explained")),
                )
                .unwrap();
            assert_eq!(finalised.status, TenderStatus::Finalised);
            assert_eq!(finalised.finalise_reason, Some(reason));
            assert!(finalised.finalised_datetime.unwrap() >= before);
            // covers: OMS-REG-PRCM-01.4
            assert_eq!(finalised.tender_number, tender.tender_number);

            // covers: OMS-REG-PRCM-06.2
            let logs = tender_logs(&connection, &id, ActivityLogType::TenderFinalised);
            assert_eq!(logs.len(), 1);
            let to: Value = serde_json::from_str(logs[0].changed_to.as_deref().unwrap()).unwrap();
            assert_eq!(to["status"], json!("FINALISED"));
            assert_eq!(to["finalise-reason"], json!(reason.as_ref()));
        }
    }
}

#[actix_rt::test]
async fn finalise_tender_needs_a_reason_and_explanation() {
    let (_, connection, connection_manager, _) = setup_all(
        "finalise_tender_needs_a_reason_and_explanation",
        MockDataInserts::all(),
    )
    .await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = service_provider.tender_service;
    let store_id = mock_store_a().id;
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("tender", 1, TenderStatus::Advertised))
        .unwrap();

    // covers: OMS-REG-PRCM-08.1
    assert_eq!(
        service.finalise_tender(&context, &store_id, finalise("tender", None, Some("Why"))),
        Err(FinaliseTenderError::ReasonRequired)
    );
    // covers: OMS-REG-PRCM-08.12
    assert_eq!(
        service.finalise_tender(
            &context,
            &store_id,
            finalise("tender", Some(TenderFinaliseReason::Other), None)
        ),
        Err(FinaliseTenderError::CommentRequiredForOther)
    );
    assert_eq!(
        service.finalise_tender(
            &context,
            &store_id,
            finalise("tender", Some(TenderFinaliseReason::Other), Some("   "))
        ),
        Err(FinaliseTenderError::CommentRequiredForOther)
    );

    // covers: OMS-REG-PRCM-08.13
    let finalised = service
        .finalise_tender(
            &context,
            &store_id,
            finalise(
                "tender",
                Some(TenderFinaliseReason::Other),
                Some("Programme closed"),
            ),
        )
        .unwrap();
    assert_eq!(
        finalised.finalise_comment.as_deref(),
        Some("Programme closed")
    );

    // covers: OMS-REG-PRCM-08.5
    assert_eq!(
        service.finalise_tender(
            &context,
            &store_id,
            finalise("tender", Some(TenderFinaliseReason::Other), Some("Again"))
        ),
        Err(FinaliseTenderError::TenderAlreadyFinalised)
    );
    assert_eq!(
        service.finalise_tender(
            &context,
            &store_id,
            finalise("missing", Some(TenderFinaliseReason::Other), Some("x"))
        ),
        Err(FinaliseTenderError::TenderDoesNotExist)
    );
}
