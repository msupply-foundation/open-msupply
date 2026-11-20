//! What a tender is missing before it can be confirmed (spec/procurement/plan/rules.md,
//! "Confirming"). The details can be saved with any of these missing; they hold up only
//! confirming.

use repository::{
    EqualFilter, RepositoryError, StorageConnection, TenderAdvertisingRoute, TenderLineFilter,
    TenderLineRepository, TenderRow, TenderSourcingType, TenderSupplierFilter,
    TenderSupplierRepository, TenderTerm,
};

/// One thing that holds up confirming: the plan's, in the order its fields are shown, then the
/// Items tab's, then the Source tab's.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TenderConfirmGap {
    Description,
    /// Only a competitive tender needs a method.
    Method,
    Incoterm,
    AdvertisementDate,
    ResponseDeadline,
    /// The term is a contract period with no length.
    ContractPeriodLength,
    /// The term is a contract end date with no date.
    ContractEndDate,
    ResponseDeadlineBeforeAdvertisement,
    /// The tender has no lines.
    NoLines,
    /// A line has no quantity.
    IncompleteLines,
    /// No supplier is invited.
    NoInvitedSupplier,
}

/// Everything that holds up confirming the tender: the Plan tab's, then the Items tab's, then
/// the Source tab's (spec/procurement/sourcing/rules.md, "Confirming").
pub fn tender_confirm_gaps(
    connection: &StorageConnection,
    tender: &TenderRow,
) -> Result<Vec<TenderConfirmGap>, RepositoryError> {
    let mut gaps = plan_gaps(tender);
    gaps.extend(items_gaps(connection, &tender.id)?);
    gaps.extend(source_gaps(connection, tender)?);
    Ok(gaps)
}

/// The tender needs lines, and each line a total quantity: a line with a total and no pack size
/// is complete (spec/procurement/items/rules.md, "Finding gaps and duplicates").
fn items_gaps(
    connection: &StorageConnection,
    tender_id: &str,
) -> Result<Vec<TenderConfirmGap>, RepositoryError> {
    let repository = TenderLineRepository::new(connection);
    let lines = TenderLineFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string()));
    if repository.count(Some(lines.clone()))? == 0 {
        return Ok(vec![TenderConfirmGap::NoLines]);
    }
    let incomplete = repository.count(Some(lines.total_quantity_is_null(true)))?;
    Ok(if incomplete > 0 {
        vec![TenderConfirmGap::IncompleteLines]
    } else {
        vec![]
    })
}

/// A tender not advertised through HSH needs an invited supplier. HSH adds its suppliers as
/// they respond, after the tender is confirmed and uploaded.
fn source_gaps(
    connection: &StorageConnection,
    tender: &TenderRow,
) -> Result<Vec<TenderConfirmGap>, RepositoryError> {
    if tender.advertising_route == TenderAdvertisingRoute::Hsh {
        return Ok(vec![]);
    }
    let invited = TenderSupplierRepository::new(connection).count(Some(
        TenderSupplierFilter::new().tender_id(EqualFilter::equal_to(tender.id.clone())),
    ))?;
    Ok(if invited == 0 {
        vec![TenderConfirmGap::NoInvitedSupplier]
    } else {
        vec![]
    })
}

/// What the plan's details are missing, in the order its fields are shown.
pub fn plan_gaps(tender: &TenderRow) -> Vec<TenderConfirmGap> {
    let mut gaps = Vec::new();

    let has_description = tender
        .description
        .as_deref()
        .is_some_and(|description| !description.trim().is_empty());
    if !has_description {
        gaps.push(TenderConfirmGap::Description);
    }
    if tender.sourcing_type == TenderSourcingType::Competitive && tender.method.is_none() {
        gaps.push(TenderConfirmGap::Method);
    }
    if tender.incoterm.is_none() {
        gaps.push(TenderConfirmGap::Incoterm);
    }
    if tender.planned_advertisement_datetime.is_none() {
        gaps.push(TenderConfirmGap::AdvertisementDate);
    }
    if tender.response_deadline_datetime.is_none() {
        gaps.push(TenderConfirmGap::ResponseDeadline);
    }
    // A term is optional; a contract period or end date needs its length or date.
    match tender.term {
        None | Some(TenderTerm::OneOff) => {}
        Some(TenderTerm::ContractPeriod) => {
            // A tender saved before the period was entered in months only may also hold years,
            // 12 months each; days alone aren't a length in months.
            let months = tender
                .contract_period_years
                .unwrap_or(0)
                .saturating_mul(12)
                .saturating_add(tender.contract_period_months.unwrap_or(0));
            if months < 1 {
                gaps.push(TenderConfirmGap::ContractPeriodLength);
            }
        }
        Some(TenderTerm::ContractEndDate) => {
            if tender.contract_end_date.is_none() {
                gaps.push(TenderConfirmGap::ContractEndDate);
            }
        }
    }
    if let (Some(advertisement), Some(deadline)) = (
        tender.planned_advertisement_datetime,
        tender.response_deadline_datetime,
    ) && deadline < advertisement
    {
        gaps.push(TenderConfirmGap::ResponseDeadlineBeforeAdvertisement);
    }

    gaps
}

#[cfg(test)]
mod test {
    use chrono::NaiveDate;
    use repository::{
        Incoterm, TenderMethod, TenderRow, TenderSourcingType, TenderStatus, TenderTerm,
    };

    use super::{TenderConfirmGap as Gap, plan_gaps};

    fn complete() -> TenderRow {
        let day = NaiveDate::from_ymd_opt(2026, 7, 1).unwrap();
        TenderRow {
            status: TenderStatus::Planning,
            sourcing_type: TenderSourcingType::Competitive,
            description: Some("Antimalarials".to_string()),
            method: Some(TenderMethod::Rft),
            incoterm: Some(Incoterm::Cif),
            planned_advertisement_datetime: Some(day.and_hms_opt(9, 0, 0).unwrap()),
            response_deadline_datetime: Some(day.and_hms_opt(17, 0, 0).unwrap()),
            term: Some(TenderTerm::OneOff),
            ..Default::default()
        }
    }

    #[test]
    fn a_complete_plan_has_no_gaps() {
        assert_eq!(plan_gaps(&complete()), vec![]);

        // The deadline may equal the advertisement date.
        let same_time = TenderRow {
            response_deadline_datetime: complete().planned_advertisement_datetime,
            ..complete()
        };
        assert_eq!(plan_gaps(&same_time), vec![]);
    }

    #[test]
    fn an_empty_plan_lists_every_gap_in_field_order() {
        let empty = TenderRow {
            sourcing_type: TenderSourcingType::Competitive,
            description: Some("  ".to_string()),
            ..Default::default()
        };
        assert_eq!(
            plan_gaps(&empty),
            vec![
                Gap::Description,
                Gap::Method,
                Gap::Incoterm,
                Gap::AdvertisementDate,
                Gap::ResponseDeadline,
            ]
        );
    }

    #[test]
    fn direct_contracting_needs_no_method() {
        let direct = TenderRow {
            sourcing_type: TenderSourcingType::DirectContracting,
            method: None,
            ..complete()
        };
        assert_eq!(plan_gaps(&direct), vec![]);
    }

    #[test]
    fn term_details() {
        let no_length = TenderRow {
            term: Some(TenderTerm::ContractPeriod),
            contract_period_years: Some(0),
            ..complete()
        };
        assert_eq!(plan_gaps(&no_length), vec![Gap::ContractPeriodLength]);
        let with_length = TenderRow {
            contract_period_months: Some(1),
            ..no_length.clone()
        };
        assert_eq!(plan_gaps(&with_length), vec![]);
        // A period saved in years before it was entered in months only still has a length; days
        // alone don't make one in months.
        let in_years = TenderRow {
            contract_period_years: Some(1),
            ..no_length.clone()
        };
        assert_eq!(plan_gaps(&in_years), vec![]);
        let days_only = TenderRow {
            contract_period_days: Some(45),
            ..no_length
        };
        assert_eq!(plan_gaps(&days_only), vec![Gap::ContractPeriodLength]);

        let no_end_date = TenderRow {
            term: Some(TenderTerm::ContractEndDate),
            ..complete()
        };
        assert_eq!(plan_gaps(&no_end_date), vec![Gap::ContractEndDate]);
    }

    #[test]
    fn deadline_before_advertisement() {
        let early_deadline = TenderRow {
            response_deadline_datetime: Some(
                NaiveDate::from_ymd_opt(2026, 6, 30)
                    .unwrap()
                    .and_hms_opt(9, 0, 0)
                    .unwrap(),
            ),
            ..complete()
        };
        assert_eq!(
            plan_gaps(&early_deadline),
            vec![Gap::ResponseDeadlineBeforeAdvertisement]
        );
    }
}
