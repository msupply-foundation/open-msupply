#[cfg(test)]
mod update {
    use chrono::NaiveDate;
    use repository::{
        ActivityLogRowRepository, ActivityLogType, InvoiceRow, InvoiceRowRepository, InvoiceStatus,
        InvoiceType, PreferenceRow, PreferenceRowRepository, PurchaseOrderLineRowRepository,
        PurchaseOrderLineStatus, PurchaseOrderRowRepository, PurchaseOrderStatus,
        mock::{
            MockDataInserts, mock_item_a, mock_item_b, mock_name_a, mock_name_store_b,
            mock_purchase_order_d, mock_store_a, mock_user_account_a,
        },
        test_db::setup_all,
    };

    use crate::{
        NullableUpdate,
        purchase_order::{
            insert::InsertPurchaseOrderInput,
            update::{UpdatePurchaseOrderError, UpdatePurchaseOrderInput},
        },
        service_provider::ServiceProvider,
    };
    use crate::{
        preference::{AuthorisePurchaseOrder, Preference},
        purchase_order_line::{
            insert::InsertPurchaseOrderLineInput,
            update::{UpdatePurchaseOrderLineInput, UpdatePurchaseOrderLineInputError},
        },
        sync::test_util_set_is_central_server,
    };

    #[actix_rt::test]
    async fn closed_purchase_order_field_edits() {
        let (_, _, connection_manager, _) =
            setup_all("closed_purchase_order_field_edits", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.purchase_order_service;
        let store_id = &mock_store_a().id;
        let purchase_order_id = "closed_purchase_order".to_string();
        let row = |context: &crate::service_provider::ServiceContext| {
            PurchaseOrderRowRepository::new(&context.connection)
                .find_one_by_id_any_store(&purchase_order_id)
                .unwrap()
                .unwrap()
        };

        service
            .insert_purchase_order(
                &context,
                store_id,
                InsertPurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    supplier_id: mock_name_a().id.to_string(),
                },
            )
            .unwrap();
        service
            .update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    status: Some(PurchaseOrderStatus::Sent),
                    ..Default::default()
                },
            )
            .unwrap();
        let sent = row(&context).sent_datetime;
        assert!(sent.is_some());

        let contract_signed = NaiveDate::from_ymd_opt(2024, 2, 1).unwrap();
        let advance_paid = NaiveDate::from_ymd_opt(2024, 2, 15).unwrap();
        service
            .update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    contract_signed_date: Some(NullableUpdate {
                        value: Some(contract_signed),
                    }),
                    advance_paid_date: Some(NullableUpdate {
                        value: Some(advance_paid),
                    }),
                    comment: Some("still editable".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        let sent_row = row(&context);
        assert_eq!(sent_row.contract_signed_date, Some(contract_signed));
        assert_eq!(sent_row.advance_paid_date, Some(advance_paid));
        assert_eq!(sent_row.comment, Some("still editable".to_string()));

        let sent_edit = NaiveDate::from_ymd_opt(2024, 1, 20)
            .unwrap()
            .and_hms_opt(9, 0, 0)
            .unwrap();
        assert_eq!(
            service.update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    sent_datetime: Some(NullableUpdate {
                        value: Some(sent_edit),
                    }),
                    ..Default::default()
                },
            ),
            Err(UpdatePurchaseOrderError::CannotEditSentPurchaseOrder)
        );
        assert_eq!(
            service.update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    reference: Some("too late".to_string()),
                    ..Default::default()
                },
            ),
            Err(UpdatePurchaseOrderError::CannotEditSentPurchaseOrder)
        );
        assert_eq!(row(&context).sent_datetime, sent);

        service
            .update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    status: Some(PurchaseOrderStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();

        assert_eq!(
            service.update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    contract_signed_date: Some(NullableUpdate { value: None }),
                    ..Default::default()
                },
            ),
            Err(UpdatePurchaseOrderError::CannotEditSentPurchaseOrder)
        );
        assert_eq!(
            service.update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    advance_paid_date: Some(NullableUpdate { value: None }),
                    ..Default::default()
                },
            ),
            Err(UpdatePurchaseOrderError::CannotEditSentPurchaseOrder)
        );
        service
            .update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    comment: Some("finalised, still editable".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        let finalised_row = row(&context);
        assert_eq!(finalised_row.contract_signed_date, Some(contract_signed));
        assert_eq!(finalised_row.advance_paid_date, Some(advance_paid));
        assert_eq!(
            finalised_row.comment,
            Some("finalised, still editable".to_string())
        );
    }

    #[actix_rt::test]
    async fn update_purchase_order_errors() {
        let (_, _, connection_manager, _) =
            setup_all("update_purchase_order_errors", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.purchase_order_service;

        let store_id = &mock_store_a().id;
        let purchase_order_id = "purchase_order_id".to_string();

        service
            .insert_purchase_order(
                &context,
                &mock_store_a().id,
                InsertPurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    supplier_id: mock_name_a().id.to_string(),
                },
            )
            .unwrap();

        // SupplierDoesNotExist
        assert_eq!(
            service.update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    supplier_id: Some("non_existent_supplier".to_string()),
                    ..Default::default()
                },
            ),
            Err(UpdatePurchaseOrderError::SupplierDoesNotExist)
        );

        // NotASupplier
        assert_eq!(
            service.update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    supplier_id: Some(mock_name_store_b().id.to_string()),
                    ..Default::default()
                },
            ),
            Err(UpdatePurchaseOrderError::NotASupplier)
        );

        // DonorDoesNotExist
        assert_eq!(
            service.update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    donor_id: Some(NullableUpdate {
                        value: Some("non_existent_donor".to_string())
                    }),
                    ..Default::default()
                },
            ),
            Err(UpdatePurchaseOrderError::DonorDoesNotExist)
        );

        // NotThisStorePurchaseOrder: store B's order, edited as store A
        let other_store_order = mock_purchase_order_d();
        assert_eq!(
            service.update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: other_store_order.id.clone(),
                    status: Some(PurchaseOrderStatus::Confirmed),
                    comment: Some("changed by store A".to_string()),
                    ..Default::default()
                },
            ),
            Err(UpdatePurchaseOrderError::NotThisStorePurchaseOrder)
        );
        // Store B's order is unchanged
        assert_eq!(
            PurchaseOrderRowRepository::new(&context.connection)
                .find_one_by_id_any_store(&other_store_order.id)
                .unwrap()
                .unwrap(),
            other_store_order
        );
    }

    #[actix_rt::test]
    async fn update_purchase_order_success() {
        let (_, _, connection_manager, _) =
            setup_all("update_purchase_order_success", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.purchase_order_service;

        let store_id = &mock_store_a().id;
        let purchase_order_id = "purchase_order_id".to_string();

        // Create a purchase order row with a valid supplier
        service
            .insert_purchase_order(
                &context,
                store_id,
                InsertPurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    supplier_id: mock_name_a().id.to_string(),
                },
            )
            .unwrap();

        let purchase_order = PurchaseOrderRowRepository::new(&context.connection)
            .find_one_by_id_any_store(&purchase_order_id.clone())
            .unwrap()
            .unwrap();

        PurchaseOrderRowRepository::new(&context.connection)
            .upsert_one(&purchase_order)
            .unwrap();

        // Create a purchase order line without a requested delivery date
        service_provider
            .purchase_order_line_service
            .insert_purchase_order_line(
                &context,
                InsertPurchaseOrderLineInput {
                    id: "purchase_order_line_a".to_string(),
                    purchase_order_id: purchase_order_id.clone(),
                    item_id_or_code: mock_item_a().id.to_string(),
                    requested_pack_size: Some(5.0),
                    requested_number_of_units: Some(10.0),
                    ..Default::default()
                },
            )
            .unwrap();

        //  Create a purchase order line with a requested delivery date
        service_provider
            .purchase_order_line_service
            .insert_purchase_order_line(
                &context,
                InsertPurchaseOrderLineInput {
                    id: "purchase_order_line_b".to_string(),
                    purchase_order_id: purchase_order_id.clone(),
                    item_id_or_code: mock_item_b().id.to_string(),
                    requested_pack_size: Some(3.0),
                    requested_number_of_units: Some(9.0),
                    requested_delivery_date: Some(NaiveDate::from_ymd_opt(2023, 12, 3).unwrap()),
                    ..Default::default()
                },
            )
            .unwrap();

        // Update the purchase order with a known discount percentage
        let discount_percentage = 10.0;
        let result = service
            .update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    supplier_discount_percentage: Some(discount_percentage),
                    comment: Some("Updated comment".to_string()),
                    status: Some(PurchaseOrderStatus::New),
                    received_at_port_date: Some(NullableUpdate {
                        value: Some(NaiveDate::from_ymd_opt(2023, 10, 1).unwrap()),
                    }),
                    requested_delivery_date: Some(NullableUpdate {
                        value: Some(NaiveDate::from_ymd_opt(2023, 12, 1).unwrap()),
                    }),
                    ..Default::default()
                },
            )
            .unwrap();

        assert_eq!(
            result.supplier_discount_percentage,
            Some(discount_percentage)
        );
        assert_eq!(result.comment, Some("Updated comment".to_string()));
        assert_eq!(result.status, PurchaseOrderStatus::New);
        assert_eq!(
            result.received_at_port_date,
            Some(NaiveDate::from_ymd_opt(2023, 10, 1).unwrap())
        );

        // Purchase order authorisation is off
        // Attempting to change status to Request Approval will update the status to Confirmed
        let result = service
            .update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    status: Some(PurchaseOrderStatus::RequestApproval),
                    ..Default::default()
                },
            )
            .unwrap();

        assert_eq!(result.status, PurchaseOrderStatus::Confirmed);

        // Check the requested delivery date is now saved on the purchase order lines
        let lines = PurchaseOrderLineRowRepository::new(&context.connection)
            .find_many_by_purchase_order_ids(std::slice::from_ref(&purchase_order_id))
            .unwrap();

        assert_eq!(
            lines[0].requested_delivery_date,
            result.requested_delivery_date
        );

        // But not on line B which already had a date
        assert_eq!(
            lines[1].requested_delivery_date,
            Some(NaiveDate::from_ymd_opt(2023, 12, 3).unwrap())
        );

        // Change Purchase Order status to Sent
        service
            .update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    status: Some(PurchaseOrderStatus::Sent),
                    ..Default::default()
                },
            )
            .unwrap();

        // The lines will now both be at Sent status
        let lines = PurchaseOrderLineRowRepository::new(&context.connection)
            .find_many_by_purchase_order_ids(std::slice::from_ref(&purchase_order_id))
            .unwrap();

        assert_eq!(lines[0].status, PurchaseOrderLineStatus::Sent);
        assert_eq!(lines[1].status, PurchaseOrderLineStatus::Sent);

        // Close line A
        service_provider
            .purchase_order_line_service
            .update_purchase_order_line(
                &context,
                store_id,
                UpdatePurchaseOrderLineInput {
                    id: "purchase_order_line_a".to_string(),
                    status: Some(PurchaseOrderLineStatus::Closed),
                    ..Default::default()
                },
            )
            .unwrap();

        // Test activity log created
        let closed_line_logs: Vec<_> = ActivityLogRowRepository::new(&context.connection)
            .find_many_by_record_id(&purchase_order_id.clone())
            .unwrap()
            .into_iter()
            .filter(|l| l.r#type == ActivityLogType::PurchaseOrderLineStatusClosed)
            .collect();

        assert_eq!(closed_line_logs.len(), 1);
        assert_eq!(
            closed_line_logs[0].r#type,
            ActivityLogType::PurchaseOrderLineStatusClosed
        );

        // A sent line's quantity can't be edited, so the order stays Sent
        assert_eq!(
            service_provider
                .purchase_order_line_service
                .update_purchase_order_line(
                    &context,
                    store_id,
                    UpdatePurchaseOrderLineInput {
                        id: "purchase_order_line_b".to_string(),
                        requested_number_of_units: Some(12.0),
                        ..Default::default()
                    },
                ),
            Err(UpdatePurchaseOrderLineInputError::CannotEditRequestedQuantity)
        );

        let mut lines = PurchaseOrderLineRowRepository::new(&context.connection)
            .find_many_by_purchase_order_ids(std::slice::from_ref(&purchase_order_id))
            .unwrap();
        lines.sort_by(|a, b| a.id.cmp(&b.id));

        assert_eq!(lines[0].status, PurchaseOrderLineStatus::Closed);
        assert_eq!(lines[1].status, PurchaseOrderLineStatus::Sent);

        let purchase_order = PurchaseOrderRowRepository::new(&context.connection)
            .find_one_by_id_any_store(&purchase_order_id.clone())
            .unwrap()
            .unwrap();

        assert_eq!(purchase_order.status, PurchaseOrderStatus::Sent);
    }

    #[actix_rt::test]
    async fn update_purchase_order_authorisation_store_override() {
        let (_, _, connection_manager, _) = setup_all(
            "update_purchase_order_authorisation_store_override",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.purchase_order_service;
        let store_id = &mock_store_a().id;
        // Written through the preference itself, as the real editor does; the
        // write path only opens on a central server.
        test_util_set_is_central_server(true);
        let set_pref = |value: bool, store_id: Option<&String>| {
            AuthorisePurchaseOrder
                .upsert(&context.connection, value, store_id.cloned())
                .unwrap();
        };
        let request_approval = |purchase_order_id: &str| {
            service
                .insert_purchase_order(
                    &context,
                    store_id,
                    InsertPurchaseOrderInput {
                        id: purchase_order_id.to_string(),
                        supplier_id: mock_name_a().id,
                    },
                )
                .unwrap();
            service
                .update_purchase_order(
                    &context,
                    store_id,
                    UpdatePurchaseOrderInput {
                        id: purchase_order_id.to_string(),
                        status: Some(PurchaseOrderStatus::RequestApproval),
                        ..Default::default()
                    },
                )
                .unwrap();
            PurchaseOrderRowRepository::new(&context.connection)
                .find_one_by_id_any_store(purchase_order_id)
                .unwrap()
                .unwrap()
                .status
        };

        // Authorisation required globally, but this store opts out: asking for
        // approval lands the order straight at Confirmed.
        set_pref(true, None);
        set_pref(false, Some(store_id));
        assert_eq!(
            request_approval("purchase_order_override_off"),
            PurchaseOrderStatus::Confirmed
        );

        // The reverse: not required globally, but this store opts in.
        set_pref(false, None);
        set_pref(true, Some(store_id));
        assert_eq!(
            request_approval("purchase_order_override_on"),
            PurchaseOrderStatus::RequestApproval
        );
    }

    #[actix_rt::test]
    async fn update_purchase_order_statuses_with_authorisation() {
        let (_, _, connection_manager, _) = setup_all(
            "update_purchase_order_success_with_authorisation",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.purchase_order_service;

        let store_id = &mock_store_a().id;
        let purchase_order_id = "purchase_order_id_with_auth".to_string();

        // Add preference to require authorisation on purchase orders
        PreferenceRowRepository::new(&context.connection)
            .upsert_one(&PreferenceRow {
                id: "authorise_purchase_order_pref".to_string(),
                key: AuthorisePurchaseOrder.key().to_string(),
                value: "true".to_string(),
                store_id: None, // Global pref so needs store: None
            })
            .unwrap();

        // NEW ORDER
        // Create a purchase order row with a valid supplier
        service
            .insert_purchase_order(
                &context,
                store_id,
                InsertPurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    supplier_id: mock_name_a().id.to_string(),
                },
            )
            .unwrap();

        let purchase_order = PurchaseOrderRowRepository::new(&context.connection)
            .find_one_by_id_any_store(&purchase_order_id.clone())
            .unwrap()
            .unwrap();

        PurchaseOrderRowRepository::new(&context.connection)
            .upsert_one(&purchase_order)
            .unwrap();

        assert_eq!(purchase_order.status, PurchaseOrderStatus::New);

        // Test activity log created
        let new_purchase_order_logs: Vec<_> = ActivityLogRowRepository::new(&context.connection)
            .find_many_by_record_id(&purchase_order_id.clone())
            .unwrap()
            .into_iter()
            .filter(|l| l.r#type == ActivityLogType::PurchaseOrderCreated)
            .collect();

        assert_eq!(new_purchase_order_logs.len(), 1);
        assert_eq!(
            new_purchase_order_logs[0].r#type,
            ActivityLogType::PurchaseOrderCreated
        );

        // Update purchase order status to Request Approval
        service
            .update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    status: Some(PurchaseOrderStatus::RequestApproval),
                    ..Default::default()
                },
            )
            .unwrap();

        // Test activity log created
        let request_approval_logs: Vec<_> = ActivityLogRowRepository::new(&context.connection)
            .find_many_by_record_id(&purchase_order_id.clone())
            .unwrap()
            .into_iter()
            .filter(|l| l.r#type == ActivityLogType::PurchaseOrderRequestApproval)
            .collect();

        assert_eq!(request_approval_logs.len(), 1);
        assert_eq!(
            request_approval_logs[0].r#type,
            ActivityLogType::PurchaseOrderRequestApproval
        );

        // Update purchase order status to Confirmed
        // User has permission to authorise
        service
            .update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    status: Some(PurchaseOrderStatus::Confirmed),
                    ..Default::default()
                },
            )
            .unwrap();

        // Test activity log created
        let confirmed_logs: Vec<_> = ActivityLogRowRepository::new(&context.connection)
            .find_many_by_record_id(&purchase_order_id.clone())
            .unwrap()
            .into_iter()
            .filter(|l| l.r#type == ActivityLogType::PurchaseOrderConfirmed)
            .collect();

        assert_eq!(confirmed_logs.len(), 1);
        assert_eq!(
            confirmed_logs[0].r#type,
            ActivityLogType::PurchaseOrderConfirmed
        );

        // Update purchase order to sent
        service
            .update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    status: Some(PurchaseOrderStatus::Sent),
                    ..Default::default()
                },
            )
            .unwrap();

        // Test activity log created
        let sent_logs: Vec<_> = ActivityLogRowRepository::new(&context.connection)
            .find_many_by_record_id(&purchase_order_id.clone())
            .unwrap()
            .into_iter()
            .filter(|l| l.r#type == ActivityLogType::PurchaseOrderSent)
            .collect();

        assert_eq!(sent_logs.len(), 1);
        assert_eq!(sent_logs[0].r#type, ActivityLogType::PurchaseOrderSent);

        // Update purchase order to finalised
        service
            .update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    status: Some(PurchaseOrderStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();

        // Test activity log created
        let finalised_logs: Vec<_> = ActivityLogRowRepository::new(&context.connection)
            .find_many_by_record_id(&purchase_order_id.clone())
            .unwrap()
            .into_iter()
            .filter(|l| l.r#type == ActivityLogType::PurchaseOrderFinalised)
            .collect();

        assert_eq!(finalised_logs.len(), 1);
        assert_eq!(
            finalised_logs[0].r#type,
            ActivityLogType::PurchaseOrderFinalised
        );

        // Total logs at end:
        let total_logs = ActivityLogRowRepository::new(&context.connection)
            .find_many_by_record_id(&purchase_order_id.clone())
            .unwrap();

        assert_eq!(total_logs.len(), 5);
    }

    /// Only a status change is logged: editing an order's fields, or setting the
    /// status it already has, leaves no activity log entry (#1590)
    #[actix_rt::test]
    async fn update_purchase_order_logs_status_changes_only() {
        let (_, _, connection_manager, _) = setup_all(
            "update_purchase_order_logs_status_changes_only",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.purchase_order_service;
        let store_id = &mock_store_a().id;
        let purchase_order_id = "purchase_order_logs_status_changes_only".to_string();
        let update = |input: UpdatePurchaseOrderInput| {
            service
                .update_purchase_order(
                    &context,
                    store_id,
                    UpdatePurchaseOrderInput {
                        id: purchase_order_id.clone(),
                        ..input
                    },
                )
                .unwrap();
        };
        let log_types = || {
            let mut logs = ActivityLogRowRepository::new(&context.connection)
                .find_many_by_record_id(&purchase_order_id)
                .unwrap();
            logs.sort_by_key(|l| l.datetime);
            logs.into_iter().map(|l| l.r#type).collect::<Vec<_>>()
        };

        service
            .insert_purchase_order(
                &context,
                store_id,
                InsertPurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    supplier_id: mock_name_a().id.to_string(),
                },
            )
            .unwrap();

        // Field edits on a NEW order
        update(UpdatePurchaseOrderInput {
            supplier_discount_percentage: Some(12.5),
            ..Default::default()
        });
        update(UpdatePurchaseOrderInput {
            reference: Some("ref".to_string()),
            ..Default::default()
        });
        assert_eq!(log_types(), vec![ActivityLogType::PurchaseOrderCreated]);

        // Confirming is logged; a field edit, or confirming again, is not
        update(UpdatePurchaseOrderInput {
            status: Some(PurchaseOrderStatus::Confirmed),
            ..Default::default()
        });
        update(UpdatePurchaseOrderInput {
            shipping_method: Some("air".to_string()),
            ..Default::default()
        });
        update(UpdatePurchaseOrderInput {
            status: Some(PurchaseOrderStatus::Confirmed),
            ..Default::default()
        });
        assert_eq!(
            log_types(),
            vec![
                ActivityLogType::PurchaseOrderCreated,
                ActivityLogType::PurchaseOrderConfirmed,
            ]
        );

        // Sending is logged; a comment edit on the SENT order is not; moving it
        // back to CONFIRMED is logged as such
        update(UpdatePurchaseOrderInput {
            status: Some(PurchaseOrderStatus::Sent),
            ..Default::default()
        });
        update(UpdatePurchaseOrderInput {
            comment: Some("comment".to_string()),
            ..Default::default()
        });
        update(UpdatePurchaseOrderInput {
            status: Some(PurchaseOrderStatus::Confirmed),
            ..Default::default()
        });
        assert_eq!(
            log_types(),
            vec![
                ActivityLogType::PurchaseOrderCreated,
                ActivityLogType::PurchaseOrderConfirmed,
                ActivityLogType::PurchaseOrderSent,
                ActivityLogType::PurchaseOrderStatusChangedFromSentToConfirmed,
            ]
        );
    }

    #[actix_rt::test]
    async fn update_purchase_order_custom_fields() {
        use repository::{
            CustomFieldDisplayMode, CustomFieldKind, CustomFieldRow, CustomFieldRowRepository,
            CustomFieldScopeRow, CustomFieldScopeRowRepository, CustomFieldValueType,
            mock::mock_purchase_order_a,
        };
        use serde_json::json;

        let (_, connection, connection_manager, _) = setup_all(
            "update_purchase_order_custom_fields",
            MockDataInserts::all(),
        )
        .await;

        CustomFieldRowRepository::new(&connection)
            .upsert_one(&CustomFieldRow {
                id: "purchase_order_user_field_1".to_string(),
                key: "purchase_order_user_field_1".to_string(),
                name: "User field 1".to_string(),
                value_type: CustomFieldValueType::Text,
                kind: CustomFieldKind::Legacy,
                deleted_datetime: None,
            })
            .unwrap();
        CustomFieldScopeRowRepository::new(&connection)
            .upsert_one(&CustomFieldScopeRow {
                id: "purchase_order_user_field_1__purchase_order".to_string(),
                custom_field_id: "purchase_order_user_field_1".to_string(),
                scope: "purchase_order".to_string(),
                display_mode: CustomFieldDisplayMode::Visible,
                ..Default::default()
            })
            .unwrap();

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.purchase_order_service;

        let id = mock_purchase_order_a().id;
        let patch = |pairs: &[(&str, serde_json::Value)]| UpdatePurchaseOrderInput {
            id: id.clone(),
            custom_fields: Some(
                pairs
                    .iter()
                    .map(|(k, v)| (k.to_string(), v.clone()))
                    .collect(),
            ),
            ..Default::default()
        };

        assert_eq!(
            service.update_purchase_order(
                &context,
                &mock_store_a().id,
                patch(&[("not_a_field", json!("x"))]),
            ),
            Err(UpdatePurchaseOrderError::UnknownCustomFieldKey(
                "not_a_field".to_string()
            ))
        );
        assert_eq!(
            service.update_purchase_order(
                &context,
                &mock_store_a().id,
                patch(&[("purchase_order_user_field_1", json!(3))]),
            ),
            Err(UpdatePurchaseOrderError::InvalidCustomFieldValue {
                key: "purchase_order_user_field_1".to_string(),
                expected: CustomFieldValueType::Text,
            })
        );

        // A key the client can't see survives a patch of a visible one
        let repo = PurchaseOrderRowRepository::new(&connection);
        let mut row = repo.find_one_by_id_any_store(&id).unwrap().unwrap();
        row.custom_fields = Some(json!({ "hidden": "keep" }));
        repo.upsert_one(&row).unwrap();

        service
            .update_purchase_order(
                &context,
                &mock_store_a().id,
                patch(&[("purchase_order_user_field_1", json!("Grant 42"))]),
            )
            .unwrap();
        assert_eq!(
            repo.find_one_by_id_any_store(&id)
                .unwrap()
                .unwrap()
                .custom_fields,
            Some(json!({ "purchase_order_user_field_1": "Grant 42", "hidden": "keep" }))
        );

        service
            .update_purchase_order(
                &context,
                &mock_store_a().id,
                patch(&[("purchase_order_user_field_1", json!(null))]),
            )
            .unwrap();
        assert_eq!(
            repo.find_one_by_id_any_store(&id)
                .unwrap()
                .unwrap()
                .custom_fields,
            Some(json!({ "hidden": "keep" }))
        );
    }

    /// Cancelling (rules § cancellation): a SENT order alone may be cancelled;
    /// the move stamps its moment, closes every line, deletes the NEW inbound
    /// shipments raised against the order, and is final.
    #[actix_rt::test]
    async fn cancel_purchase_order() {
        let (_, _, connection_manager, _) =
            setup_all("cancel_purchase_order", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.purchase_order_service;
        let store_id = &mock_store_a().id;
        let purchase_order_id = "cancel_purchase_order".to_string();
        let order = |context: &crate::service_provider::ServiceContext| {
            PurchaseOrderRowRepository::new(&context.connection)
                .find_one_by_id_any_store(&purchase_order_id)
                .unwrap()
                .unwrap()
        };
        let move_to = |status: PurchaseOrderStatus| {
            service.update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    status: Some(status),
                    ..Default::default()
                },
            )
        };

        service
            .insert_purchase_order(
                &context,
                store_id,
                InsertPurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    supplier_id: mock_name_a().id.to_string(),
                },
            )
            .unwrap();
        service_provider
            .purchase_order_line_service
            .insert_purchase_order_line(
                &context,
                InsertPurchaseOrderLineInput {
                    id: "cancel_purchase_order_line".to_string(),
                    purchase_order_id: purchase_order_id.clone(),
                    item_id_or_code: mock_item_a().id,
                    requested_pack_size: Some(1.0),
                    requested_number_of_units: Some(10.0),
                    ..Default::default()
                },
            )
            .unwrap();

        // Only a SENT order can be cancelled
        assert_eq!(
            move_to(PurchaseOrderStatus::Cancelled),
            Err(UpdatePurchaseOrderError::CannotCancelPurchaseOrder)
        );
        move_to(PurchaseOrderStatus::Confirmed).unwrap();
        assert_eq!(
            move_to(PurchaseOrderStatus::Cancelled),
            Err(UpdatePurchaseOrderError::CannotCancelPurchaseOrder)
        );
        move_to(PurchaseOrderStatus::Sent).unwrap();

        // A shipment that has progressed past NEW blocks cancelling
        let invoice_repo = InvoiceRowRepository::new(&context.connection);
        let shipment = |id: &str, status: InvoiceStatus| InvoiceRow {
            id: id.to_string(),
            store_id: mock_store_a().id,
            name_id: mock_name_a().id,
            r#type: InvoiceType::InboundShipment,
            status,
            purchase_order_id: Some(purchase_order_id.clone()),
            ..Default::default()
        };
        invoice_repo
            .upsert_one(&shipment("cancel_po_shipped", InvoiceStatus::Shipped))
            .unwrap();
        invoice_repo
            .upsert_one(&shipment("cancel_po_new", InvoiceStatus::New))
            .unwrap();
        assert_eq!(
            move_to(PurchaseOrderStatus::Cancelled),
            Err(UpdatePurchaseOrderError::InboundShipmentsInProgress)
        );
        invoice_repo.delete("cancel_po_shipped").unwrap();

        // Cancelling stamps the moment, closes the lines and deletes the NEW shipment
        move_to(PurchaseOrderStatus::Cancelled).unwrap();
        let cancelled = order(&context);
        assert_eq!(cancelled.status, PurchaseOrderStatus::Cancelled);
        assert!(cancelled.cancelled_datetime.is_some());
        assert!(cancelled.sent_datetime.is_some());
        let line = PurchaseOrderLineRowRepository::new(&context.connection)
            .find_one_by_id_any_store("cancel_purchase_order_line")
            .unwrap()
            .unwrap();
        assert_eq!(line.status, PurchaseOrderLineStatus::Closed);
        assert_eq!(invoice_repo.find_one_by_id("cancel_po_new").unwrap(), None);
        let cancelled_logs: Vec<_> = ActivityLogRowRepository::new(&context.connection)
            .find_many_by_record_id(&purchase_order_id)
            .unwrap()
            .into_iter()
            .filter(|l| l.r#type == ActivityLogType::PurchaseOrderCancelled)
            .collect();
        assert_eq!(cancelled_logs.len(), 1);

        // Cancelling is final: no state change, and no field but the comment
        for status in [
            PurchaseOrderStatus::New,
            PurchaseOrderStatus::Sent,
            PurchaseOrderStatus::Finalised,
            PurchaseOrderStatus::Cancelled,
        ] {
            assert_eq!(
                move_to(status),
                Err(UpdatePurchaseOrderError::CannotReopenCancelledPurchaseOrder)
            );
        }
        assert_eq!(
            service.update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    contract_signed_date: Some(NullableUpdate {
                        value: NaiveDate::from_ymd_opt(2026, 1, 1),
                    }),
                    ..Default::default()
                },
            ),
            Err(UpdatePurchaseOrderError::CannotEditSentPurchaseOrder)
        );
        service
            .update_purchase_order(
                &context,
                store_id,
                UpdatePurchaseOrderInput {
                    id: purchase_order_id.clone(),
                    comment: Some("still editable".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(order(&context).comment.as_deref(), Some("still editable"));
        assert_eq!(
            service_provider
                .purchase_order_line_service
                .update_purchase_order_line(
                    &context,
                    store_id,
                    UpdatePurchaseOrderLineInput {
                        id: "cancel_purchase_order_line".to_string(),
                        comment: Some(NullableUpdate {
                            value: Some("refused".to_string()),
                        }),
                        ..Default::default()
                    },
                ),
            Err(crate::purchase_order_line::update::UpdatePurchaseOrderLineInputError::CannotEditPurchaseOrderLine)
        );
    }
}
