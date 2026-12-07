//! Tenders needing attention (spec/procurement/overview/rules.md): a tender whose supply term
//! is ending is approaching expiry, and one whose term has ended is due for finalising.

use chrono::{DateTime, FixedOffset, Months, NaiveDate, NaiveDateTime, Utc};
use repository::{TenderRow, TenderStatus, TenderTerm};

use super::common::contract_period_months;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TenderAttention {
    /// From 6 months before the term ends up to and including the day it ends. Never a one-off
    /// purchase.
    ApproachingExpiry,
    /// From the day after the term ends.
    DueForFinalising,
}

const ONE_OFF_TERM_MONTHS: u32 = 3;
const APPROACHING_EXPIRY_MONTHS: u32 = 6;

/// The current day in the time zone, as the dashboard counts days.
pub fn today_in_time_zone(time_zone: &FixedOffset) -> NaiveDate {
    day_in_time_zone(&Utc::now().naive_utc(), time_zone)
}

/// The day a UTC datetime falls on in the time zone.
pub(crate) fn day_in_time_zone(datetime: &NaiveDateTime, time_zone: &FixedOffset) -> NaiveDate {
    DateTime::<Utc>::from_naive_utc_and_offset(*datetime, Utc)
        .with_timezone(time_zone)
        .date_naive()
}

/// The day the tender's term ends, if it has one that can be worked out. A one-off purchase and
/// a contract period run from the day the tender was confirmed, in `time_zone`; a contract
/// period is counted in whole months, as `contract_period_months` reads it.
pub fn tender_term_end_date(tender: &TenderRow, time_zone: &FixedOffset) -> Option<NaiveDate> {
    let confirmed_day = || {
        tender
            .confirmed_datetime
            .map(|confirmed| day_in_time_zone(&confirmed, time_zone))
    };

    match tender.term? {
        TenderTerm::OneOff => confirmed_day()?.checked_add_months(Months::new(ONE_OFF_TERM_MONTHS)),
        TenderTerm::ContractPeriod => {
            let months = u32::try_from(contract_period_months(tender))
                .ok()
                .filter(|months| *months > 0)?;
            confirmed_day()?.checked_add_months(Months::new(months))
        }
        TenderTerm::ContractEndDate => tender.contract_end_date,
        TenderTerm::NoTerm => None,
    }
}

/// Whether the tender needs attention on `today`, a day in `time_zone`. Only a tender that has
/// been confirmed and isn't finalised can.
pub fn tender_attention(
    tender: &TenderRow,
    today: NaiveDate,
    time_zone: &FixedOffset,
) -> Option<TenderAttention> {
    match tender.status {
        TenderStatus::Planning | TenderStatus::Finalised => return None,
        TenderStatus::Confirmed
        | TenderStatus::Advertised
        | TenderStatus::ResponsesReceived
        | TenderStatus::Evaluation
        | TenderStatus::NegotiationAndAward => {}
    }

    let term_end = tender_term_end_date(tender, time_zone)?;
    if today > term_end {
        return Some(TenderAttention::DueForFinalising);
    }
    if tender.term == Some(TenderTerm::OneOff) {
        return None;
    }
    let approaching_from = term_end.checked_sub_months(Months::new(APPROACHING_EXPIRY_MONTHS))?;
    (today >= approaching_from).then_some(TenderAttention::ApproachingExpiry)
}

#[cfg(test)]
mod test {
    use chrono::{FixedOffset, NaiveDate};
    use repository::{TenderRow, TenderStatus, TenderTerm};

    use super::{TenderAttention, tender_attention, tender_term_end_date};

    fn date(year: i32, month: u32, day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(year, month, day).unwrap()
    }

    fn utc() -> FixedOffset {
        FixedOffset::east_opt(0).unwrap()
    }

    fn confirmed_on(day: NaiveDate, term: TenderTerm) -> TenderRow {
        TenderRow {
            status: TenderStatus::Confirmed,
            term: Some(term),
            confirmed_datetime: Some(day.and_hms_opt(10, 0, 0).unwrap()),
            ..Default::default()
        }
    }

    fn ending_on(end: NaiveDate) -> TenderRow {
        TenderRow {
            contract_end_date: Some(end),
            ..confirmed_on(date(2025, 1, 1), TenderTerm::ContractEndDate)
        }
    }

    const TODAY: (i32, u32, u32) = (2026, 6, 15);

    fn attention(tender: &TenderRow) -> Option<TenderAttention> {
        let (year, month, day) = TODAY;
        tender_attention(tender, date(year, month, day), &utc())
    }

    #[test]
    fn contract_end_date() {
        // covers: OMS-REG-PRCM-OVW-05.1
        assert_eq!(
            attention(&ending_on(date(2026, 11, 1))),
            Some(TenderAttention::ApproachingExpiry)
        );
        assert_eq!(
            attention(&ending_on(date(2026, 12, 15))),
            Some(TenderAttention::ApproachingExpiry)
        );
        // covers: OMS-REG-PRCM-OVW-05.2
        assert_eq!(attention(&ending_on(date(2026, 12, 16))), None);
        assert_eq!(attention(&ending_on(date(2027, 6, 1))), None);
        // covers: OMS-REG-PRCM-OVW-05.3
        assert_eq!(
            attention(&ending_on(date(2026, 1, 1))),
            Some(TenderAttention::DueForFinalising)
        );
    }

    #[test]
    fn contract_period_counted_from_confirmation() {
        let period = |years, months, days| TenderRow {
            contract_period_years: years,
            contract_period_months: months,
            contract_period_days: days,
            ..confirmed_on(date(2025, 6, 1), TenderTerm::ContractPeriod)
        };

        // covers: OMS-REG-PRCM-OVW-05.4
        // Ends 2026-08-01, within 6 months of today.
        assert_eq!(
            attention(&period(Some(1), Some(2), None)),
            Some(TenderAttention::ApproachingExpiry)
        );
        // Ends 2027-06-01, more than 6 months away.
        assert_eq!(attention(&period(Some(2), None, None)), None);
        // covers: OMS-REG-PRCM-OVW-05.5
        // Ends 2026-06-01 (1 year; the days are left out), before today.
        assert_eq!(
            attention(&period(Some(1), Some(0), Some(10))),
            Some(TenderAttention::DueForFinalising)
        );
        // A period with no length can't end, and days alone are no length.
        assert_eq!(attention(&period(None, Some(0), None)), None);
        assert_eq!(attention(&period(None, None, Some(45))), None);
    }

    #[test]
    fn contract_period_end_date_leaves_out_days() {
        // The end date counts the same whole months the Term text shows: 1 month and 10 days
        // reads "1 month", so it ends 1 month after confirmation.
        let tender = TenderRow {
            contract_period_months: Some(1),
            contract_period_days: Some(10),
            ..confirmed_on(date(2026, 3, 1), TenderTerm::ContractPeriod)
        };
        assert_eq!(
            tender_term_end_date(&tender, &utc()),
            Some(date(2026, 4, 1))
        );
        let in_years = TenderRow {
            contract_period_years: Some(1),
            contract_period_months: Some(6),
            ..confirmed_on(date(2026, 3, 1), TenderTerm::ContractPeriod)
        };
        assert_eq!(
            tender_term_end_date(&in_years, &utc()),
            Some(date(2027, 9, 1))
        );
    }

    #[test]
    fn one_off_purchase_ends_three_months_after_confirmation() {
        // covers: OMS-REG-PRCM-OVW-05.6
        assert_eq!(
            attention(&confirmed_on(date(2026, 3, 1), TenderTerm::OneOff)),
            Some(TenderAttention::DueForFinalising)
        );
        // covers: OMS-REG-PRCM-OVW-05.7
        // Ends 2026-07-01: inside 6 months, but a one-off purchase is never approaching expiry.
        assert_eq!(
            attention(&confirmed_on(date(2026, 4, 1), TenderTerm::OneOff)),
            None
        );
    }

    #[test]
    fn day_boundaries() {
        // covers: OMS-REG-PRCM-OVW-05.12
        assert_eq!(
            attention(&ending_on(date(2026, 6, 15))),
            Some(TenderAttention::ApproachingExpiry)
        );
        // covers: OMS-REG-PRCM-OVW-05.13
        assert_eq!(
            attention(&ending_on(date(2026, 6, 14))),
            Some(TenderAttention::DueForFinalising)
        );
        // A one-off purchase ending today is not yet due; ending yesterday it is.
        assert_eq!(
            attention(&confirmed_on(date(2026, 3, 15), TenderTerm::OneOff)),
            None
        );
        assert_eq!(
            attention(&confirmed_on(date(2026, 3, 14), TenderTerm::OneOff)),
            Some(TenderAttention::DueForFinalising)
        );
    }

    #[test]
    fn confirmation_day_is_the_day_in_the_store_time_zone() {
        // Confirmed at 2026-03-14 20:00 UTC, which is 2026-03-15 in UTC+13: the one-off term
        // ends 2026-06-15 there, so on 2026-06-15 it is not yet due.
        let tender = TenderRow {
            confirmed_datetime: Some(date(2026, 3, 14).and_hms_opt(20, 0, 0).unwrap()),
            ..confirmed_on(date(2026, 3, 14), TenderTerm::OneOff)
        };
        let utc_plus_13 = FixedOffset::east_opt(13 * 60 * 60).unwrap();
        assert_eq!(
            tender_attention(&tender, date(2026, 6, 15), &utc_plus_13),
            None
        );
        assert_eq!(
            tender_attention(&tender, date(2026, 6, 15), &utc()),
            Some(TenderAttention::DueForFinalising)
        );
    }

    #[test]
    fn excluded_tenders() {
        // covers: OMS-REG-PRCM-OVW-05.8
        let planning = TenderRow {
            status: TenderStatus::Planning,
            ..ending_on(date(2026, 1, 1))
        };
        assert_eq!(attention(&planning), None);
        // covers: OMS-REG-PRCM-OVW-05.9
        let finalised = TenderRow {
            status: TenderStatus::Finalised,
            ..ending_on(date(2026, 1, 1))
        };
        assert_eq!(attention(&finalised), None);
        // covers: OMS-REG-PRCM-OVW-05.10
        let no_term = TenderRow {
            term: None,
            ..ending_on(date(2026, 1, 1))
        };
        assert_eq!(attention(&no_term), None);
        let no_term_chosen = TenderRow {
            term: Some(TenderTerm::NoTerm),
            ..ending_on(date(2026, 1, 1))
        };
        assert_eq!(attention(&no_term_chosen), None);
    }

    #[test]
    fn never_both() {
        // covers: OMS-REG-PRCM-OVW-05.11
        // The result is one value or none, so no tender is both; walk the days around an end
        // date to show each day gets exactly one answer, switching once at the end.
        let tender = ending_on(date(2026, 6, 15));
        let mut seen = Vec::new();
        for offset in -200i64..=200 {
            let today = date(2026, 6, 15) + chrono::Duration::days(offset);
            let result = tender_attention(&tender, today, &utc());
            if seen.last() != Some(&result) {
                seen.push(result);
            }
        }
        assert_eq!(
            seen,
            vec![
                None,
                Some(TenderAttention::ApproachingExpiry),
                Some(TenderAttention::DueForFinalising)
            ]
        );
    }
}
