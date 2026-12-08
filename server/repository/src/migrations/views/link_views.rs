use super::*;
use crate::migrations::sql;

pub(crate) struct ViewMigration;

impl ViewMigrationFragment for ViewMigration {
    fn drop_view(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        sql!(
            connection,
            r#"
                DROP VIEW IF EXISTS document_view;
                DROP VIEW IF EXISTS name_store_join_view;
                DROP VIEW IF EXISTS store_view;
                DROP VIEW IF EXISTS name_tag_join_view;
                DROP VIEW IF EXISTS master_list_name_join_view;
                DROP VIEW IF EXISTS invoice_view;
                DROP VIEW IF EXISTS prescription_request_view;
                DROP VIEW IF EXISTS prescription_request_line_view;
                DROP VIEW IF EXISTS requisition_view;
                DROP VIEW IF EXISTS rnr_form_view;
                DROP VIEW IF EXISTS name_insurance_join_view;
                DROP VIEW IF EXISTS contact_view;
                DROP VIEW IF EXISTS indicator_value_view;
                DROP VIEW IF EXISTS stock_line_view;
                DROP VIEW IF EXISTS purchase_order_view;
                DROP VIEW IF EXISTS invoice_line_view;
                DROP VIEW IF EXISTS purchase_order_line_view;
                DROP VIEW IF EXISTS stocktake_line_view;
                DROP VIEW IF EXISTS encounter_view;
                DROP VIEW IF EXISTS program_enrolment_view;
                DROP VIEW IF EXISTS vaccination_view;
                DROP VIEW IF EXISTS barcode_view;  -- removed but keep drop for cleanup
                DROP VIEW IF EXISTS barcode_proposal_view;
                DROP VIEW IF EXISTS consumption_estimate_view;
                DROP VIEW IF EXISTS common_medicine_view;
                DROP VIEW IF EXISTS goods_received_view;  -- removed but keep drop for cleanup
                DROP VIEW IF EXISTS goods_received_line_view;  -- removed but keep drop for cleanup
                DROP VIEW IF EXISTS item_variant_view;
                DROP VIEW IF EXISTS program_event_view;
                DROP VIEW IF EXISTS requisition_line_view;
                DROP VIEW IF EXISTS master_list_line_view;
                DROP VIEW IF EXISTS rnr_form_line_view;
                DROP VIEW IF EXISTS item_category_join_view;
                DROP VIEW IF EXISTS item_warning_join_view;
                DROP VIEW IF EXISTS item_direction_view;
                DROP VIEW IF EXISTS item_store_join_view;
                DROP VIEW IF EXISTS vaccine_course_item_view;
                DROP VIEW IF EXISTS ancillary_item_view;
                DROP VIEW IF EXISTS changelog_view;
                DROP VIEW IF EXISTS tender_line_view;
                DROP VIEW IF EXISTS tender_supplier_view;
                DROP VIEW IF EXISTS tender_quote_view;
            "#
        )?;

        Ok(())
    }

    fn rebuild_view(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        sql!(
            connection,
            r#"
                CREATE VIEW document_view AS
                SELECT document.*, name_link.name_id as owner_name_id
                FROM document
                LEFT JOIN name_link ON document.owner_name_link_id = name_link.id;

                CREATE VIEW name_store_join_view AS
                SELECT
                    name_store_join.*,
                    name_link.name_id as name_id
                FROM
                    name_store_join
                JOIN
                    name_link ON name_store_join.name_link_id = name_link.id;

                CREATE VIEW store_view AS
                SELECT
                    store.*,
                    name_link.name_id as name_id
                FROM
                    store
                JOIN
                    name_link ON store.name_link_id = name_link.id;


                CREATE VIEW name_tag_join_view AS
                SELECT
                    name_tag_join.*,
                    name_link.name_id as name_id
                FROM
                    name_tag_join
                JOIN
                    name_link ON name_tag_join.name_link_id = name_link.id;

                CREATE VIEW master_list_name_join_view AS
                SELECT
                    master_list_name_join.*,
                    name_link.name_id as name_id
                FROM
                    master_list_name_join
                JOIN
                    name_link ON master_list_name_join.name_link_id = name_link.id;

                CREATE VIEW invoice_view AS
                SELECT
                    invoice.*,
                    name_link.name_id as name_id,
                    default_donor_link.name_id as default_donor_id
                FROM
                    invoice
                JOIN
                    name_link ON invoice.name_link_id = name_link.id
                LEFT JOIN
                    name_link AS default_donor_link ON invoice.default_donor_link_id = default_donor_link.id;

                CREATE VIEW prescription_request_view AS
                SELECT
                    prescription_request.*,
                    patient_link.name_id as patient_id
                FROM
                    prescription_request
                JOIN
                    name_link AS patient_link ON prescription_request.patient_link_id = patient_link.id;

                CREATE VIEW prescription_request_line_view AS
                SELECT
                    prescription_request_line.*,
                    line_item_link.item_id as item_id
                FROM
                    prescription_request_line
                JOIN
                    item_link AS line_item_link ON prescription_request_line.item_link_id = line_item_link.id;

                CREATE VIEW requisition_view AS
                SELECT
                    requisition.*,
                    name_link.name_id as name_id,
                    destination_customer_link.name_id as destination_customer_id
                FROM
                    requisition
                JOIN
                    name_link ON requisition.name_link_id = name_link.id
                LEFT JOIN
                    name_link AS destination_customer_link ON requisition.destination_customer_link_id = destination_customer_link.id;

                CREATE VIEW rnr_form_view AS
                SELECT
                    rnr_form.*,
                    name_link.name_id as name_id
                FROM
                    rnr_form
                JOIN
                    name_link ON rnr_form.name_link_id = name_link.id;

                CREATE VIEW name_insurance_join_view AS
                SELECT
                    name_insurance_join.*,
                    name_link.name_id as name_id
                FROM
                    name_insurance_join
                JOIN
                    name_link ON name_insurance_join.name_link_id = name_link.id;

                CREATE VIEW contact_view AS
                SELECT
                    contact.*,
                    name_link.name_id as name_id
                FROM
                    contact
                JOIN
                    name_link ON contact.name_link_id = name_link.id;

                CREATE VIEW indicator_value_view AS
                SELECT
                    indicator_value.*,
                    name_link.name_id as customer_name_id
                FROM
                    indicator_value
                JOIN
                    name_link ON indicator_value.customer_name_link_id = name_link.id;

                CREATE VIEW stock_line_view AS
                SELECT
                    stock_line.*,
                    item_link.item_id as item_id,
                    supplier_link.name_id as supplier_id,
                    donor_link.name_id as donor_id,
                    manufacturer_link.name_id as manufacturer_id
                FROM
                    stock_line
                JOIN
                    item_link ON stock_line.item_link_id = item_link.id
                LEFT JOIN
                    name_link AS supplier_link ON stock_line.supplier_link_id = supplier_link.id
                LEFT JOIN
                    name_link AS donor_link ON stock_line.donor_link_id = donor_link.id
                LEFT JOIN
                    name_link AS manufacturer_link ON stock_line.manufacturer_link_id = manufacturer_link.id;

                CREATE VIEW purchase_order_view AS
                SELECT
                    purchase_order.*,
                    supplier_link.name_id as supplier_name_id,
                    donor_link.name_id as donor_id
                FROM
                    purchase_order
                LEFT JOIN
                    name_link AS supplier_link ON purchase_order.supplier_name_link_id = supplier_link.id
                LEFT JOIN
                    name_link AS donor_link ON purchase_order.donor_link_id = donor_link.id;

                CREATE VIEW invoice_line_view AS
                SELECT
                    invoice_line.*,
                    item_link.item_id as item_id,
                    donor_link.name_id as donor_id,
                    manufacturer_link.name_id as manufacturer_id
                FROM
                    invoice_line
                JOIN
                    item_link ON invoice_line.item_link_id = item_link.id
                LEFT JOIN
                    name_link AS donor_link ON invoice_line.donor_link_id = donor_link.id
                LEFT JOIN
                    name_link AS manufacturer_link ON invoice_line.manufacturer_link_id = manufacturer_link.id;

                CREATE VIEW purchase_order_line_view AS
                SELECT
                    purchase_order_line.*,
                    item_link.item_id as item_id,
                    manufacturer_link.name_id as manufacturer_id
                FROM
                    purchase_order_line
                JOIN
                    item_link ON purchase_order_line.item_link_id = item_link.id
                LEFT JOIN
                    name_link AS manufacturer_link ON purchase_order_line.manufacturer_link_id = manufacturer_link.id;

                CREATE VIEW stocktake_line_view AS
                SELECT
                    stocktake_line.*,
                    item_link.item_id as item_id,
                    donor_link.name_id as donor_id,
                    manufacturer_link.name_id as manufacturer_id
                FROM
                    stocktake_line
                JOIN
                    item_link ON stocktake_line.item_link_id = item_link.id
                LEFT JOIN
                    name_link AS donor_link ON stocktake_line.donor_link_id = donor_link.id
                LEFT JOIN
                    name_link AS manufacturer_link ON stocktake_line.manufacturer_link_id = manufacturer_link.id;

                CREATE VIEW encounter_view AS
                SELECT
                    encounter.*,
                    patient_link.name_id as patient_id
                FROM
                    encounter
                JOIN
                    name_link AS patient_link ON encounter.patient_link_id = patient_link.id;

                CREATE VIEW program_enrolment_view AS
                SELECT
                    program_enrolment.*,
                    patient_link.name_id as patient_id
                FROM
                    program_enrolment
                JOIN
                    name_link AS patient_link ON program_enrolment.patient_link_id = patient_link.id;

                CREATE VIEW vaccination_view AS
                SELECT
                    vaccination.*,
                    patient_link.name_id as patient_id,
                    vaccination_item_link.item_id as item_id,
                    facility_link.name_id as facility_name_id
                FROM
                    vaccination
                JOIN
                    name_link AS patient_link ON vaccination.patient_link_id = patient_link.id
                LEFT JOIN
                    item_link AS vaccination_item_link ON vaccination.item_link_id = vaccination_item_link.id
                LEFT JOIN
                    name_link AS facility_link ON vaccination.facility_name_link_id = facility_link.id;

                CREATE VIEW barcode_proposal_view AS
                SELECT
                    barcode_proposal.*,
                    item_link.item_id as item_id,
                    manufacturer_link.name_id as manufacturer_id
                FROM
                    barcode_proposal
                JOIN
                    item_link ON barcode_proposal.item_link_id = item_link.id
                LEFT JOIN
                    name_link AS manufacturer_link ON barcode_proposal.manufacturer_link_id = manufacturer_link.id;

                CREATE VIEW consumption_estimate_view AS
                SELECT
                    consumption_estimate.*,
                    item_link.item_id as item_id
                FROM
                    consumption_estimate
                JOIN
                    item_link ON consumption_estimate.item_link_id = item_link.id;

                CREATE VIEW common_medicine_view AS
                SELECT
                    common_medicine.*,
                    item_link.item_id as item_id
                FROM
                    common_medicine
                JOIN
                    item_link ON common_medicine.item_link_id = item_link.id;

                CREATE VIEW item_variant_view AS
                SELECT
                    item_variant.*,
                    item_link.item_id as item_id,
                    manufacturer_link.name_id as manufacturer_id
                FROM
                    item_variant
                JOIN
                    item_link ON item_variant.item_link_id = item_link.id
                LEFT JOIN
                    name_link AS manufacturer_link ON item_variant.manufacturer_link_id = manufacturer_link.id;

                CREATE VIEW program_event_view AS
                SELECT
                    program_event.*,
                    patient_link.name_id as patient_id
                FROM
                    program_event
                LEFT JOIN
                    name_link AS patient_link ON program_event.patient_link_id = patient_link.id;

                CREATE VIEW requisition_line_view AS
                SELECT
                    requisition_line.*,
                    item_link.item_id as item_id
                FROM
                    requisition_line
                JOIN
                    item_link ON requisition_line.item_link_id = item_link.id;

                CREATE VIEW master_list_line_view AS
                SELECT
                    master_list_line.*,
                    item_link.item_id as item_id
                FROM
                    master_list_line
                JOIN
                    item_link ON master_list_line.item_link_id = item_link.id;

                CREATE VIEW rnr_form_line_view AS
                SELECT
                    rnr_form_line.*,
                    item_link.item_id as item_id
                FROM
                    rnr_form_line
                JOIN
                    item_link ON rnr_form_line.item_link_id = item_link.id;

                CREATE VIEW item_category_join_view AS
                SELECT
                    item_category_join.*,
                    item_link.item_id as item_id
                FROM
                    item_category_join
                JOIN
                    item_link ON item_category_join.item_link_id = item_link.id;

                CREATE VIEW item_warning_join_view AS
                SELECT
                    item_warning_join.*,
                    item_link.item_id as item_id
                FROM
                    item_warning_join
                JOIN
                    item_link ON item_warning_join.item_link_id = item_link.id;

                CREATE VIEW item_direction_view AS
                SELECT
                    item_direction.*,
                    item_link.item_id as item_id
                FROM
                    item_direction
                JOIN
                    item_link ON item_direction.item_link_id = item_link.id;

                CREATE VIEW item_store_join_view AS
                SELECT
                    item_store_join.*,
                    item_link.item_id as item_id
                FROM
                    item_store_join
                JOIN
                    item_link ON item_store_join.item_link_id = item_link.id;

                CREATE VIEW vaccine_course_item_view AS
                SELECT
                    vaccine_course_item.*,
                    item_link.item_id as item_id
                FROM
                    vaccine_course_item
                JOIN
                    item_link ON vaccine_course_item.item_link_id = item_link.id;

                CREATE VIEW ancillary_item_view AS
                SELECT
                    ancillary_item.*,
                    principal_link.item_id as item_id,
                    ancillary_link.item_id as ancillary_item_id
                FROM
                    ancillary_item
                JOIN
                    item_link AS principal_link ON ancillary_item.item_link_id = principal_link.id
                JOIN
                    item_link AS ancillary_link ON ancillary_item.ancillary_item_link_id = ancillary_link.id;

                CREATE VIEW changelog_view AS
                SELECT
                    changelog.*,
                    patient_link.name_id AS patient_id
                FROM
                    changelog
                LEFT JOIN
                    name_link AS patient_link ON changelog.patient_link_id = patient_link.id;

                CREATE VIEW tender_line_view AS
                SELECT
                    tender_line.*,
                    item_link.item_id as item_id
                FROM
                    tender_line
                JOIN
                    item_link ON tender_line.item_link_id = item_link.id;

                CREATE VIEW tender_supplier_view AS
                SELECT
                    tender_supplier.*,
                    supplier_link.name_id as supplier_name_id
                FROM
                    tender_supplier
                JOIN
                    name_link AS supplier_link ON tender_supplier.supplier_name_link_id = supplier_link.id;

                CREATE VIEW tender_quote_view AS
                SELECT
                    tender_quote.*,
                    manufacturer_link.name_id as manufacturer_id
                FROM
                    tender_quote
                LEFT JOIN
                    name_link AS manufacturer_link ON tender_quote.manufacturer_link_id = manufacturer_link.id;
            "#
        )?;

        Ok(())
    }
}
