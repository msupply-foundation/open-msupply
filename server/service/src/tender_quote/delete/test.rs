use repository::{
    ActivityLogType, SyncFileReferenceRowRepository, TenderDocumentRowRepository, TenderStatus,
    mock::mock_store_a,
};
use serde_json::json;

use super::*;
use crate::{
    tender::{common::is_high_risk_tender_log, test_util::tender_at_status},
    tender_quote::test_data::*,
};

fn delete(id: &str, reason: &str) -> DeleteTenderQuoteInput {
    DeleteTenderQuoteInput {
        id: id.to_string(),
        reason: reason.to_string(),
    }
}

impl Fixture {
    fn delete(&self, input: DeleteTenderQuoteInput) -> Result<String, DeleteTenderQuoteError> {
        self.service_provider
            .tender_quote_service
            .delete_tender_quote(&self.context(), &mock_store_a().id, input)
    }
}

#[actix_rt::test]
async fn deleting_a_quote() {
    let fixture = setup("tender_quote_delete", TenderStatus::Evaluation).await;

    // covers: OMS-REG-PRCM-SRC-08.5
    let reason = "The supplier withdrew this offer";
    assert_eq!(
        fixture.delete(delete(QUOTE_1B, reason)),
        Ok(QUOTE_1B.to_string())
    );
    assert_eq!(fixture.quote(QUOTE_1B), None);
    // The supplier's other quotes stay.
    assert!(fixture.quote(QUOTE_1A).is_some());

    // Its document goes with it; the version's file reference is kept, marked removed.
    // covers: OMS-REG-PRCM-SRC-08.6
    assert_eq!(
        TenderDocumentRowRepository::new(&fixture.connection)
            .find_one_by_id(QUOTE_1B_PHOTO)
            .unwrap(),
        None
    );
    let version = SyncFileReferenceRowRepository::new(&fixture.connection)
        .find_one_by_id(QUOTE_1B_PHOTO_VERSION)
        .unwrap()
        .unwrap();
    assert!(version.deleted_datetime.is_some());

    // A high-risk entry against the tender and against the quote, holding the reason and every
    // detail the quote had, with how it was judged.
    // covers: OMS-REG-PRCM-SRC-08.7
    assert!(is_high_risk_tender_log(
        &ActivityLogType::TenderQuoteDeleted
    ));
    let tender_logs = fixture.logs(TENDER, ActivityLogType::TenderQuoteDeleted);
    let quote_logs = fixture.logs(QUOTE_1B, ActivityLogType::TenderQuoteDeleted);
    assert_eq!(tender_logs.len(), 1);
    assert_eq!(quote_logs.len(), 1);
    assert_eq!(quote_logs[0].changed_from, tender_logs[0].changed_from);
    assert_eq!(quote_logs[0].changed_to, tender_logs[0].changed_to);
    assert_eq!(
        parse(&tender_logs[0].changed_to),
        json!({
            "supplier": "name_b",
            "line-number": 1,
            "item-code": "item_a_code",
            "item-name": "Item A",
            "reason": reason,
        })
    );
    assert_eq!(
        parse(&tender_logs[0].changed_from),
        json!({
            "supplier": "name_b",
            "line-number": 1,
            "item-code": "item_a_code",
            "item-name": "Item A",
            "change-reason": null,
            "supplier-reference": "quote_change_1b_reference",
            "offered-number-of-packs": 10.0,
            "offered-pack-size": 20.0,
            "price-per-pack": 4.5,
            "currency": "USD",
            "shelf-life": "24 months",
            "manufacturer": "Manufacturer",
            "brand-name": "Brand",
            "country-of-origin": "New Zealand",
            "manufacturer-lead-time-weeks": 4,
            "delivery-time-weeks": 2,
            "delivery-method": "SEA",
            "lead-time-comment": "Lead time comment",
            "supplier-comment": "Supplier comment",
            "evaluation-outcome": "ACCEPTABLE",
            "preferred": false,
            "rank": 2,
            "price-adjustment-percent": 0.0,
            "evaluator-comment": null,
            "document-count": 1,
        })
    );
}

#[actix_rt::test]
async fn a_delete_needs_a_reason() {
    let fixture = setup("tender_quote_delete_reason", TenderStatus::Evaluation).await;

    // covers: OMS-REG-PRCM-SRC-08.3
    for reason in ["", "  "] {
        assert_eq!(
            fixture.delete(delete(QUOTE_1B, reason)),
            Err(DeleteTenderQuoteError::ReasonRequired),
            "{reason:?}"
        );
    }
    assert!(fixture.quote(QUOTE_1B).is_some());
    assert!(
        TenderDocumentRowRepository::new(&fixture.connection)
            .find_one_by_id(QUOTE_1B_PHOTO)
            .unwrap()
            .is_some()
    );
    assert!(
        fixture
            .logs(TENDER, ActivityLogType::TenderQuoteDeleted)
            .is_empty()
    );
}

#[actix_rt::test]
async fn deleting_closes_up_its_lines_ranks() {
    let fixture = setup("tender_quote_delete_ranks", TenderStatus::Evaluation).await;

    // covers: OMS-REG-PRCM-EVL-05.21
    fixture.delete(delete(QUOTE_1B, "Withdrawn")).unwrap();
    assert_eq!(
        fixture.line_1_ranks(),
        vec![
            (QUOTE_1A.to_string(), Some(1), true),
            (QUOTE_1C.to_string(), Some(2), false),
        ]
    );

    // covers: OMS-REG-PRCM-EVL-05.24
    fixture.delete(delete(QUOTE_1A, "Withdrawn")).unwrap();
    assert_eq!(
        fixture.line_1_ranks(),
        vec![(QUOTE_1C.to_string(), Some(1), false)]
    );
    // The entry keeps the rank and preferred mark the quote had.
    let old = parse(&fixture.logs(QUOTE_1A, ActivityLogType::TenderQuoteDeleted)[0].changed_from);
    assert_eq!(old["rank"], json!(1));
    assert_eq!(old["preferred"], json!(true));
    assert_eq!(old["evaluation-outcome"], json!("ACCEPTABLE"));
    assert_eq!(old["document-count"], json!(0));
}

#[actix_rt::test]
async fn quotes_are_deleted_from_responses_received_until_finalised() {
    let fixture = setup("tender_quote_delete_status", TenderStatus::Evaluation).await;

    // covers: OMS-REG-PRCM-SRC-08.14
    fixture.set_tender(tender_at_status(TENDER, 1, TenderStatus::Finalised));
    assert_eq!(
        fixture.delete(delete(QUOTE_2A, "Withdrawn")),
        Err(DeleteTenderQuoteError::TenderIsFinalised)
    );
    for status in [
        TenderStatus::Planning,
        TenderStatus::Confirmed,
        TenderStatus::Advertised,
    ] {
        fixture.set_tender(tender_at_status(TENDER, 1, status));
        assert_eq!(
            fixture.delete(delete(QUOTE_2A, "Withdrawn")),
            Err(DeleteTenderQuoteError::QuotesNotReceived),
            "{status:?}"
        );
    }
    assert!(fixture.quote(QUOTE_2A).is_some());

    assert_eq!(
        fixture.delete(delete(OTHER_STORE_QUOTE, "Withdrawn")),
        Err(DeleteTenderQuoteError::NotThisStoreTender)
    );
    assert!(fixture.quote(OTHER_STORE_QUOTE).is_some());
    assert_eq!(
        fixture.delete(delete("no_such_quote", "Withdrawn")),
        Err(DeleteTenderQuoteError::TenderQuoteDoesNotExist)
    );

    for (status, quote) in [
        (TenderStatus::ResponsesReceived, QUOTE_2A),
        (TenderStatus::Evaluation, QUOTE_1C),
        (TenderStatus::NegotiationAndAward, QUOTE_1B),
    ] {
        fixture.set_tender(tender_at_status(TENDER, 1, status));
        fixture.delete(delete(quote, "Withdrawn")).unwrap();
        assert_eq!(fixture.quote(quote), None, "{status:?}");
    }
}
