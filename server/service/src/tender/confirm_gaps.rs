//! What a tender is missing before it can be confirmed (spec/procurement/plan/rules.md,
//! "Confirming"). The details can be saved with any of these missing; they hold up only
//! confirming.

use repository::{RepositoryError, StorageConnection, TenderRow, TenderSourcingType, TenderTerm};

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
    Term,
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

/// Everything that holds up confirming the tender.
///
/// TO-DO: add the Items and Source gaps, which read the tender's lines and invited suppliers
/// through `_connection`.
pub fn tender_confirm_gaps(
    _connection: &StorageConnection,
    tender: &TenderRow,
) -> Result<Vec<TenderConfirmGap>, RepositoryError> {
    Ok(plan_gaps(tender))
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
    match tender.term {
        None => gaps.push(TenderConfirmGap::Term),
        Some(TenderTerm::ContractPeriod) => {
            let has_length = [
                tender.contract_period_years,
                tender.contract_period_months,
                tender.contract_period_days,
            ]
            .iter()
            .any(|part| part.unwrap_or(0) > 0);
            if !has_length {
                gaps.push(TenderConfirmGap::ContractPeriodLength);
            }
        }
        Some(TenderTerm::ContractEndDate) => {
            if tender.contract_end_date.is_none() {
                gaps.push(TenderConfirmGap::ContractEndDate);
            }
        }
        Some(TenderTerm::OneOff) => {}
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
                Gap::Term,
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
            contract_period_days: Some(1),
            ..no_length
        };
        assert_eq!(plan_gaps(&with_length), vec![]);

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
