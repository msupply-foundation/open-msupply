use chrono::{NaiveDate, Utc};
use repository::{
    DatetimeFilter, EqualFilter, InvoiceLineFilter, InvoiceLineRepository, LocationMovementRow,
    RepositoryError,
    location_movement::{LocationMovementFilter, LocationMovementRepository},
};
use repository::{
    InvoiceLineRow, InvoiceLineType, InvoiceRow, InvoiceStatus, InvoiceType, StockLineRow,
    StorageConnection,
};
use util::constants::AVG_NUMBER_OF_DAYS_IN_A_MONTH;

use crate::{
    NullableUpdate,
    invoice::{
        common::{
            InvoiceLineHasNoStockLine, calculate_foreign_currency_total, calculate_total_after_tax,
            generate_batches_total_number_of_packs_update, get_invoice_status_datetime,
            get_lines_for_invoice,
        },
        invoice_date_utils::handle_new_backdated_datetime,
        stock_effect::{StockEffect, stock_effects},
    },
    store_preference::get_store_preferences,
};

use super::{
    UpdateOutboundShipment, UpdateOutboundShipmentError, UpdateOutboundShipmentStatus,
    backdated_datetime_change,
};

pub(crate) struct GenerateResult {
    pub(crate) batches_to_update: Option<Vec<StockLineRow>>,
    pub(crate) update_invoice: InvoiceRow,
    pub(crate) lines_to_trim: Option<Vec<InvoiceLineRow>>,
    /// All of the invoice's lines, when it's being backdated (they need re-allocation
    /// at the new date). Deleted via the stock out line service rather than trimmed,
    /// so the stock they had reserved is released.
    pub(crate) backdated_lines_to_delete: Option<Vec<InvoiceLineRow>>,
    pub(crate) location_movements: Option<Vec<LocationMovementRow>>,
    pub(crate) update_lines: Option<Vec<InvoiceLineRow>>,
}

pub(crate) fn generate(
    store_id: &str,
    existing_invoice: InvoiceRow,
    UpdateOutboundShipment {
        id: _,
        status: input_status,
        on_hold: input_on_hold,
        comment: input_comment,
        their_reference: input_their_reference,
        colour: input_colour,
        transport_reference: input_transport_reference,
        tax: input_tax,
        currency_id: input_currency_id,
        currency_rate: input_currency_rate,
        expected_delivery_date: input_expected_delivery_date,
        shipping_method_id,
        campaign_id: input_campaign_id,
        backdated_datetime: input_backdated_datetime,
        custom_fields: input_custom_fields,
    }: UpdateOutboundShipment,
    connection: &StorageConnection,
) -> Result<GenerateResult, UpdateOutboundShipmentError> {
    let store_preferences = get_store_preferences(connection, store_id)?;
    let new_backdated_datetime =
        backdated_datetime_change(input_backdated_datetime, &existing_invoice);
    let new_status = UpdateOutboundShipmentStatus::full_status_option(&input_status);
    let should_update_batches_total_number_of_packs = match &new_status {
        // Backdating removes every line below, so there's nothing left to issue stock for
        Some(_) if new_backdated_datetime.is_some() => false,
        Some(to) => {
            stock_effects(&InvoiceType::OutboundShipment, &existing_invoice.status, to)
                == StockEffect::ReduceStock
        }
        None => false,
    };
    let mut update_invoice = existing_invoice.clone();

    set_new_status_datetime(&mut update_invoice, &input_status);

    update_invoice.comment = input_comment.or(update_invoice.comment);
    update_invoice.their_reference = input_their_reference.or(update_invoice.their_reference);
    update_invoice.on_hold = input_on_hold.unwrap_or(update_invoice.on_hold);
    update_invoice.colour = input_colour.or(update_invoice.colour);
    update_invoice.transport_reference =
        input_transport_reference.or(update_invoice.transport_reference);
    update_invoice.tax_percentage = input_tax
        .map(|tax| tax.percentage)
        .unwrap_or(update_invoice.tax_percentage);
    let currency_changed = input_currency_id.is_some() || input_currency_rate.is_some();
    update_invoice.currency_id = input_currency_id.or(update_invoice.currency_id);
    update_invoice.currency_rate = input_currency_rate.unwrap_or(update_invoice.currency_rate);
    update_invoice.shipping_method_id = shipping_method_id
        .map(|s| s.value)
        .unwrap_or(update_invoice.shipping_method_id);
    update_invoice.campaign_id = input_campaign_id
        .map(|c| c.value)
        .unwrap_or(update_invoice.campaign_id);
    update_invoice.custom_fields = crate::invoice::custom_fields::apply_custom_fields_patch(
        update_invoice.custom_fields,
        input_custom_fields,
    );

    if let Some(status) = input_status.clone() {
        update_invoice.status = status.full_status()
    }

    // Already validated in validate
    if let Some(backdated_datetime) = new_backdated_datetime {
        handle_new_backdated_datetime(
            &mut update_invoice,
            backdated_datetime.naive_utc(),
            Utc::now().naive_utc(),
        );
    }

    let expected_delivery_date = calculate_expected_delivery_date(
        &update_invoice,
        input_expected_delivery_date,
        store_preferences.months_lead_time,
    );

    update_invoice.expected_delivery_date = expected_delivery_date;

    let batches_to_update = if should_update_batches_total_number_of_packs {
        Some(
            generate_batches_total_number_of_packs_update(&update_invoice.id, connection).map_err(
                |e| match e {
                    InvoiceLineHasNoStockLine::InvoiceLineHasNoStockLine(line) => {
                        UpdateOutboundShipmentError::InvoiceLineHasNoStockLine(line)
                    }
                    InvoiceLineHasNoStockLine::DatabaseError(e) => {
                        UpdateOutboundShipmentError::DatabaseError(e)
                    }
                },
            )?,
        )
    } else {
        None
    };

    let location_movements = if let Some(batches) = batches_to_update.clone() {
        Some(generate_location_movements(connection, &batches, store_id)?)
    } else {
        None
    };

    let mut update_lines = if update_invoice.tax_percentage.is_some() || currency_changed {
        Some(generate_update_for_lines(
            connection,
            &update_invoice.id,
            update_invoice.tax_percentage,
            currency_changed,
            update_invoice.currency_id.clone(),
            &update_invoice.currency_rate,
        )?)
    } else {
        None
    };

    let mut lines_to_trim = lines_to_trim(connection, &existing_invoice, &input_status)?;

    // When backdating, delete all existing lines (they need re-allocation at the new
    // date) and clear update_lines so deleted lines don't get re-inserted. The lines are
    // returned separately from lines_to_trim because they're deleted via the stock out
    // line service, which releases the stock they had reserved (lines_to_trim only ever
    // holds lines that reserve nothing - unallocated and zero quantity lines). That set
    // is a subset of every line, so it's cleared to avoid deleting a line twice.
    let backdated_lines_to_delete = if new_backdated_datetime.is_some() {
        update_lines = None;
        lines_to_trim = None;
        let all_lines = get_lines_for_invoice(connection, &existing_invoice.id)?;
        match all_lines.is_empty() {
            true => None,
            false => Some(all_lines.into_iter().map(|l| l.invoice_line_row).collect()),
        }
    } else {
        None
    };

    Ok(GenerateResult {
        batches_to_update,
        lines_to_trim,
        backdated_lines_to_delete,
        update_invoice,
        location_movements,
        update_lines,
    })
}

fn calculate_expected_delivery_date(
    invoice: &InvoiceRow,
    delivery_date_input: Option<NullableUpdate<NaiveDate>>,
    months_lead_time: f64,
) -> Option<NaiveDate> {
    match (
        delivery_date_input,
        invoice.expected_delivery_date,
        &invoice.status,
    ) {
        (Some(new_delivery_date), ..) => new_delivery_date.value,
        (None, None, InvoiceStatus::Shipped) => {
            let months_lead_time_in_days =
                (months_lead_time * AVG_NUMBER_OF_DAYS_IN_A_MONTH) as i64;
            invoice.shipped_datetime.map(|shipped_datetime| {
                (shipped_datetime + chrono::Duration::days(months_lead_time_in_days)).date()
            })
        }
        _ => invoice.expected_delivery_date,
    }
}

// If status changed to allocated and above, remove unallocated and empty lines
fn lines_to_trim(
    connection: &StorageConnection,
    invoice: &InvoiceRow,
    status: &Option<UpdateOutboundShipmentStatus>,
) -> Result<Option<Vec<InvoiceLineRow>>, RepositoryError> {
    // Status sequence for outbound shipment: New, Allocated, Picked, Shipped
    if invoice.status != InvoiceStatus::New {
        return Ok(None);
    }

    let new_invoice_status = match UpdateOutboundShipmentStatus::full_status_option(status) {
        Some(new_invoice_status) => new_invoice_status,
        None => return Ok(None),
    };

    if new_invoice_status == InvoiceStatus::New {
        return Ok(None);
    }

    // If new invoice status is not new and previous invoice status is new
    // add all unallocated lines or empty lines to be deleted

    let mut lines = InvoiceLineRepository::new(connection).query_by_filter(
        InvoiceLineFilter::new()
            .invoice_id(EqualFilter::equal_to(invoice.id.to_string()))
            .r#type(InvoiceLineType::UnallocatedStock.equal_to()),
    )?;

    let mut empty_lines = InvoiceLineRepository::new(connection).query_by_filter(
        InvoiceLineFilter::new()
            .invoice_id(EqualFilter::equal_to(invoice.id.to_string()))
            .number_of_packs(EqualFilter::equal_to(0.0))
            .r#type(InvoiceLineType::StockOut.equal_to()),
    )?;

    if lines.is_empty() && empty_lines.is_empty() {
        return Ok(None);
    }

    lines.append(&mut empty_lines);

    let invoice_line_rows = lines.into_iter().map(|l| l.invoice_line_row).collect();
    Ok(Some(invoice_line_rows))
}

fn set_new_status_datetime(
    invoice: &mut InvoiceRow,
    status: &Option<UpdateOutboundShipmentStatus>,
) {
    let new_status = match status {
        Some(status) => status,
        None => return, // There's no status to update
    };

    if new_status.full_status() == invoice.status {
        // The invoice already has this status, there's nothing to do.
        return;
    }

    // Use the invoice's backdated datetime if it's set, otherwise use now
    let current_datetime = get_invoice_status_datetime(invoice);

    // Status sequence for outbound shipment: New, Allocated, Picked, Shipped
    match (&invoice.status, new_status) {
        // From Shipped to Any, ignore
        (InvoiceStatus::Shipped, _) => {}
        // From New to Shipped, Picked, Allocated
        (InvoiceStatus::New, UpdateOutboundShipmentStatus::Shipped) => {
            invoice.allocated_datetime = Some(current_datetime);
            invoice.picked_datetime = Some(current_datetime);
            invoice.shipped_datetime = Some(current_datetime)
        }
        (InvoiceStatus::New, UpdateOutboundShipmentStatus::Picked) => {
            invoice.allocated_datetime = Some(current_datetime);
            invoice.picked_datetime = Some(current_datetime);
        }
        (InvoiceStatus::New, UpdateOutboundShipmentStatus::Allocated) => {
            invoice.allocated_datetime = Some(current_datetime);
        }
        // From Allocated to Shipped or Picked
        (InvoiceStatus::Allocated, UpdateOutboundShipmentStatus::Shipped) => {
            invoice.picked_datetime = Some(current_datetime);
            invoice.shipped_datetime = Some(current_datetime)
        }
        (InvoiceStatus::Allocated, UpdateOutboundShipmentStatus::Picked) => {
            invoice.picked_datetime = Some(current_datetime)
        }
        // From Picked to Shipped
        (InvoiceStatus::Picked, UpdateOutboundShipmentStatus::Shipped) => {
            invoice.shipped_datetime = Some(current_datetime)
        }
        _ => {}
    }
}

/// The shipment's tax rate applies to its stock lines; a service charge keeps its
/// own. A new currency or rate re-prices every line, service charges included
/// (#2997): the foreign currency total adds up the lines' foreign prices.
fn generate_update_for_lines(
    connection: &StorageConnection,
    invoice_id: &str,
    tax_percentage: Option<f64>,
    currency_changed: bool,
    currency_id: Option<String>,
    currency_rate: &f64,
) -> Result<Vec<InvoiceLineRow>, UpdateOutboundShipmentError> {
    let line_types = if currency_changed {
        vec![InvoiceLineType::StockOut, InvoiceLineType::Service]
    } else {
        vec![InvoiceLineType::StockOut]
    };
    let invoice_lines = InvoiceLineRepository::new(connection).query_by_filter(
        InvoiceLineFilter::new()
            .invoice_id(EqualFilter::equal_to(invoice_id.to_string()))
            .r#type(EqualFilter::equal_any(line_types)),
    )?;

    let mut result = Vec::new();
    for invoice_line in invoice_lines {
        let mut invoice_line_row = invoice_line.invoice_line_row.clone();

        if tax_percentage.is_some() && invoice_line_row.r#type == InvoiceLineType::StockOut {
            invoice_line_row.tax_percentage = tax_percentage;
            invoice_line_row.total_after_tax =
                calculate_total_after_tax(invoice_line_row.total_before_tax, tax_percentage);
        }

        invoice_line_row.foreign_currency_price_before_tax = calculate_foreign_currency_total(
            connection,
            invoice_line_row.total_before_tax,
            currency_id.clone(),
            currency_rate,
        )?;

        // Only write lines that change, so a save doesn't rewrite (and sync) every line
        if invoice_line_row != invoice_line.invoice_line_row {
            result.push(invoice_line_row);
        }
    }

    Ok(result)
}

pub fn generate_location_movements(
    connection: &StorageConnection,
    batches: &Vec<StockLineRow>,
    store_id: &str,
) -> Result<Vec<LocationMovementRow>, RepositoryError> {
    let mut movements: Vec<LocationMovementRow> = Vec::new();
    let mut movements_filter: Vec<LocationMovementRow> = Vec::new();

    let location_movement_repo = LocationMovementRepository::new(connection);

    for batch in batches {
        if batch.location_id.is_some() && batch.total_number_of_packs <= 0.0 {
            let filter = location_movement_repo
                .query_by_filter(
                    LocationMovementFilter::new()
                        .enter_datetime(DatetimeFilter::is_null(false))
                        .exit_datetime(DatetimeFilter::is_null(true))
                        .location_id(EqualFilter::equal_to(
                            batch.location_id.clone().unwrap_or_default().to_owned(),
                        ))
                        .stock_line_id(EqualFilter::equal_to(batch.id.to_string()))
                        .store_id(EqualFilter::equal_to(store_id.to_string())),
                )?
                .into_iter()
                .map(|l| l.location_movement_row)
                .min_by_key(|l| l.enter_datetime);

            if let Some(filter) = filter {
                movements_filter.push(filter);
            }
        }
    }

    for movement in movements_filter {
        let mut movement = movement;
        movement.exit_datetime = Some(Utc::now().naive_utc());
        movements.push(movement);
    }

    Ok(movements)
}
