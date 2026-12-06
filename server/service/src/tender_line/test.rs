use repository::{
    TenderRowRepository, TenderStatus,
    mock::{mock_item_a, mock_item_b},
};

use crate::{
    tender::test_util::tender_row,
    tender_line::{
        DeleteTenderLineError, InsertTenderLineError, InsertTenderLineInput, test_util::setup,
    },
};

fn line(id: &str, tender_id: &str, item_id: &str) -> InsertTenderLineInput {
    InsertTenderLineInput {
        id: id.to_string(),
        tender_id: tender_id.to_string(),
        item_id: item_id.to_string(),
        ..Default::default()
    }
}

#[actix_rt::test]
async fn tender_lines_while_planning() {
    let test = setup("tender_lines_while_planning", TenderStatus::Planning).await;
    let (connection, context, store_id) = (&test.connection, &test.context, &test.store_id);
    let service = &test.service_provider.tender_line_service;
    TenderRowRepository::new(connection)
        .upsert_one(&tender_row("other_tender", 2, TenderStatus::Planning))
        .unwrap();

    // covers: OMS-REG-PRCM-01.6
    // covers: OMS-REG-PRCM-01.7
    let first = service
        .insert_tender_line(
            context,
            store_id,
            line("line_1", "tender", &mock_item_a().id),
        )
        .unwrap();
    let second = service
        .insert_tender_line(
            context,
            store_id,
            line("line_2", "tender", &mock_item_b().id),
        )
        .unwrap();
    let same_item = service
        .insert_tender_line(
            context,
            store_id,
            line("line_3", "tender", &mock_item_a().id),
        )
        .unwrap();
    assert_eq!(
        (first.line_number, second.line_number, same_item.line_number),
        (1, 2, 3)
    );
    assert_eq!(same_item.item_id, first.item_id);
    // Numbers are per tender.
    let other = service
        .insert_tender_line(
            context,
            store_id,
            line("other_line", "other_tender", &mock_item_a().id),
        )
        .unwrap();
    assert_eq!(other.line_number, 1);

    // Deleting renumbers the lines after it, and the next line follows the last, so numbers
    // stay unique.
    service
        .delete_tender_line(context, store_id, "line_3")
        .unwrap();
    service
        .delete_tender_line(context, store_id, "line_1")
        .unwrap();
    let next = service
        .insert_tender_line(
            context,
            store_id,
            line("line_4", "tender", &mock_item_b().id),
        )
        .unwrap();
    assert_eq!(next.line_number, 2);

    assert_eq!(
        service.insert_tender_line(
            context,
            store_id,
            line("line_4", "tender", &mock_item_a().id)
        ),
        Err(InsertTenderLineError::TenderLineAlreadyExists)
    );
    assert_eq!(
        service.insert_tender_line(context, store_id, line("line_5", "tender", "no_such_item")),
        Err(InsertTenderLineError::ItemDoesNotExist)
    );
    assert_eq!(
        service.insert_tender_line(
            context,
            store_id,
            line("line_5", "missing", &mock_item_a().id)
        ),
        Err(InsertTenderLineError::TenderDoesNotExist)
    );
    assert_eq!(
        service.delete_tender_line(context, store_id, "line_1"),
        Err(DeleteTenderLineError::TenderLineDoesNotExist)
    );
}

#[actix_rt::test]
async fn tender_lines_locked_after_planning() {
    let test = setup("tender_lines_locked_after_planning", TenderStatus::Planning).await;
    let (connection, context, store_id) = (&test.connection, &test.context, &test.store_id);
    let service = &test.service_provider.tender_line_service;
    let repo = TenderRowRepository::new(connection);
    service
        .insert_tender_line(context, store_id, line("line", "tender", &mock_item_a().id))
        .unwrap();

    // covers: OMS-REG-PRCM-03.2
    // covers: OMS-REG-PRCM-08.6
    for status in [
        TenderStatus::Confirmed,
        TenderStatus::Advertised,
        TenderStatus::Evaluation,
        TenderStatus::Finalised,
    ] {
        repo.upsert_one(&tender_row("tender", 1, status)).unwrap();
        assert_eq!(
            service.insert_tender_line(
                context,
                store_id,
                line("another", "tender", &mock_item_b().id)
            ),
            Err(InsertTenderLineError::TenderNotInPlanning),
            "{status:?}"
        );
        assert_eq!(
            service.delete_tender_line(context, store_id, "line"),
            Err(DeleteTenderLineError::TenderNotInPlanning),
            "{status:?}"
        );
    }
}
