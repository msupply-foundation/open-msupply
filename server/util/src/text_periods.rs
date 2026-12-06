//! Periods of time and dates written in free text, such as a supplier's "24 months" or
//! "Exp 31/03/2028", read as numbers so they can be compared and sorted.
//!
//! Reading free text is best effort: what can't be read is left out rather than guessed at.
//! A caller decides what to do with text that holds nothing readable.

use std::{ops::Range, sync::LazyLock};

use chrono::{Datelike, Months, NaiveDate};
use regex::Regex;

use crate::last_day_of_the_month;

/// The average length of a month in days, for periods given in days or weeks.
const DAYS_PER_MONTH: f64 = 365.25 / 12.0;

/// The unit a period is given in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PeriodUnit {
    Day,
    Week,
    Month,
    Year,
}

/// A period of time found in text, such as "24 months" or "1.5 years".
#[derive(Clone, Debug, PartialEq)]
pub struct TextPeriod {
    pub amount: f64,
    pub unit: PeriodUnit,
    /// Where it was found, in bytes.
    pub span: Range<usize>,
}

impl TextPeriod {
    /// The period in whole months, rounded down. Days and weeks count at an average month's
    /// length.
    pub fn whole_months(&self) -> i32 {
        let months = match self.unit {
            PeriodUnit::Day => self.amount / DAYS_PER_MONTH,
            PeriodUnit::Week => self.amount * 7.0 / DAYS_PER_MONTH,
            PeriodUnit::Month => self.amount,
            PeriodUnit::Year => self.amount * 12.0,
        };
        // A small allowance, so 1.5 years is 18 months rather than 17.999….
        (months + 1e-9).floor() as i32
    }
}

/// A date found in text, such as "2028-03-31" or "31/03/2028".
#[derive(Clone, Debug, PartialEq)]
pub struct TextDate {
    pub date: NaiveDate,
    /// Where it was found, in bytes.
    pub span: Range<usize>,
}

static PERIOD: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)\b(\d+(?:[.,]\d+)?)\s*(years?|yrs?|y|months?|mths?|mos?|m|weeks?|wks?|w|days?|d)\b",
    )
    .expect("the period pattern is valid")
});

static YEAR_FIRST_DATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b").expect("the year-first pattern is valid")
});

static DAY_FIRST_DATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b").expect("the day-first pattern is valid")
});

static MONTH_AND_YEAR: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b(\d{1,2})[/.-](\d{4})\b").expect("the month-and-year pattern is valid")
});

/// Every period of time in the text, in the order written: a number followed by a unit of
/// days, weeks, months or years, as "24 months", "36m", "2 yrs" or "1.5 years". A decimal
/// comma reads as a decimal point.
///
/// ```
/// # use util::{periods_in_text, PeriodUnit};
/// let periods = periods_in_text("Delivery in 6 weeks; shelf life 2 years");
/// assert_eq!(periods.len(), 2);
/// assert_eq!(periods[0].unit, PeriodUnit::Week);
/// assert_eq!(periods[1].whole_months(), 24);
/// ```
pub fn periods_in_text(text: &str) -> Vec<TextPeriod> {
    PERIOD
        .captures_iter(text)
        .filter_map(|captures| {
            let whole = captures.get(0)?;
            let amount: f64 = captures[1].replace(',', ".").parse().ok()?;
            let unit = match captures[2].to_lowercase().chars().next()? {
                'd' => PeriodUnit::Day,
                'w' => PeriodUnit::Week,
                'm' => PeriodUnit::Month,
                'y' => PeriodUnit::Year,
                _ => return None,
            };
            Some(TextPeriod {
                amount,
                unit,
                span: whole.range(),
            })
        })
        .collect()
}

/// Every date in the text, in the order written. A date reads year first with dashes
/// ("2028-03-31"), or day first with slashes, dots or dashes ("31/03/2028", "31.03.2028"). A
/// month and year alone ("03/2028") reads as the last day of that month, as an expiry date
/// written that way means. A number that isn't a real date, such as "31/02/2028", is left out.
///
/// ```
/// # use chrono::NaiveDate;
/// # use util::dates_in_text;
/// let dates = dates_in_text("Exp 03/2028, made 2025-04-01");
/// assert_eq!(dates[0].date, NaiveDate::from_ymd_opt(2028, 3, 31).unwrap());
/// assert_eq!(dates[1].date, NaiveDate::from_ymd_opt(2025, 4, 1).unwrap());
/// ```
pub fn dates_in_text(text: &str) -> Vec<TextDate> {
    let mut dates: Vec<TextDate> = Vec::new();
    // Every full date written, real or not: a month and year inside one is part of it.
    let mut full_dates: Vec<Range<usize>> = Vec::new();
    let number = |value: &str| value.parse::<u32>().ok();

    for captures in YEAR_FIRST_DATE.captures_iter(text) {
        let (Some(whole), Some(year), Some(month), Some(day)) = (
            captures.get(0),
            number(&captures[1]),
            number(&captures[2]),
            number(&captures[3]),
        ) else {
            continue;
        };
        full_dates.push(whole.range());
        if let Some(date) = NaiveDate::from_ymd_opt(year as i32, month, day) {
            dates.push(TextDate {
                date,
                span: whole.range(),
            });
        }
    }
    for captures in DAY_FIRST_DATE.captures_iter(text) {
        let (Some(whole), Some(day), Some(month), Some(year)) = (
            captures.get(0),
            number(&captures[1]),
            number(&captures[2]),
            number(&captures[3]),
        ) else {
            continue;
        };
        if overlaps(&full_dates, &whole.range()) {
            continue;
        }
        full_dates.push(whole.range());
        if let Some(date) = NaiveDate::from_ymd_opt(year as i32, month, day) {
            dates.push(TextDate {
                date,
                span: whole.range(),
            });
        }
    }
    for captures in MONTH_AND_YEAR.captures_iter(text) {
        let (Some(whole), Some(month), Some(year)) =
            (captures.get(0), number(&captures[1]), number(&captures[2]))
        else {
            continue;
        };
        // "31/03/2028" also holds "03/2028": the whole date has it.
        if overlaps(&full_dates, &whole.range()) {
            continue;
        }
        if let Some(first) = NaiveDate::from_ymd_opt(year as i32, month, 1) {
            dates.push(TextDate {
                date: last_day_of_the_month(&first),
                span: whole.range(),
            });
        }
    }

    dates.sort_by_key(|date| date.span.start);
    dates
}

fn overlaps(spans: &[Range<usize>], span: &Range<usize>) -> bool {
    spans
        .iter()
        .any(|other| other.start < span.end && span.start < other.end)
}

/// The months from `from` to `to`, rounded down: 0 for less than a month ahead, and negative
/// when `to` is earlier, -1 for less than a month before. A month is whole once the same day of
/// the month is reached, or the month's last day when it is shorter.
///
/// ```
/// # use chrono::NaiveDate;
/// # use util::whole_months_between;
/// let day = |y, m, d| NaiveDate::from_ymd_opt(y, m, d).unwrap();
/// assert_eq!(whole_months_between(day(2026, 1, 31), day(2026, 2, 28)), 1);
/// assert_eq!(whole_months_between(day(2026, 1, 15), day(2026, 3, 14)), 1);
/// assert_eq!(whole_months_between(day(2026, 3, 15), day(2026, 1, 15)), -2);
/// assert_eq!(whole_months_between(day(2026, 3, 15), day(2026, 3, 1)), -1);
/// ```
pub fn whole_months_between(from: NaiveDate, to: NaiveDate) -> i32 {
    if to < from {
        let back = whole_months_between(to, from);
        // Exact when counting back the whole months lands on `to`, or past it from a month's
        // last day (28 Feb back one month is 28 Jan, past 31 Jan).
        let exact = from
            .checked_sub_months(Months::new(back as u32))
            .is_some_and(|date| date <= to);
        return if exact { -back } else { -back - 1 };
    }
    let mut months = (to.year() - from.year()) * 12 + to.month() as i32 - from.month() as i32;
    let reaches_day =
        to.day() >= from.day() || to == last_day_of_the_month(&to) && to.day() < from.day();
    if !reaches_day {
        months -= 1;
    }
    months
}

#[cfg(test)]
mod test {
    use super::*;

    fn day(year: i32, month: u32, day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(year, month, day).unwrap()
    }

    fn months(text: &str) -> Vec<i32> {
        periods_in_text(text)
            .iter()
            .map(TextPeriod::whole_months)
            .collect()
    }

    #[test]
    fn periods_written_in_different_ways() {
        assert_eq!(months("24 months"), vec![24]);
        assert_eq!(months("24 Months"), vec![24]);
        assert_eq!(months("36m"), vec![36]);
        assert_eq!(months("18 mths"), vec![18]);
        assert_eq!(months("12 mo"), vec![12]);
        assert_eq!(months("1 month"), vec![1]);
        assert_eq!(months("2 years"), vec![24]);
        assert_eq!(months("3 yrs"), vec![36]);
        assert_eq!(months("5y"), vec![60]);
        assert_eq!(months("1.5 years"), vec![18]);
        assert_eq!(months("1,5 years"), vec![18]);
    }

    #[test]
    fn days_and_weeks_count_at_an_average_month() {
        assert_eq!(months("730 days"), vec![23]);
        assert_eq!(months("731 days"), vec![24]);
        assert_eq!(months("13 weeks"), vec![2]);
        assert_eq!(months("29 days"), vec![0]);
    }

    #[test]
    fn every_period_in_the_order_written() {
        let periods = periods_in_text("Delivery within 3 months; minimum 24 months shelf life");
        assert_eq!(periods.len(), 2);
        assert_eq!(periods[0].whole_months(), 3);
        assert_eq!(periods[1].whole_months(), 24);
        assert_eq!(
            &"Delivery within 3 months; minimum 24 months shelf life"[periods[1].span.clone()],
            "24 months"
        );
    }

    #[test]
    fn numbers_without_a_unit_of_time_are_not_periods() {
        assert!(periods_in_text("").is_empty());
        assert!(periods_in_text("24").is_empty());
        assert!(periods_in_text("Pack of 100").is_empty());
        assert!(periods_in_text("5 mL vial").is_empty());
        assert!(periods_in_text("500 mg").is_empty());
        assert!(periods_in_text("2028-03-31").is_empty());
        assert!(periods_in_text("Long shelf life").is_empty());
    }

    #[test]
    fn dates_year_first() {
        let dates = dates_in_text("2028-03-31");
        assert_eq!(dates.len(), 1);
        assert_eq!(dates[0].date, day(2028, 3, 31));
        assert_eq!(dates[0].span, 0..10);
        assert_eq!(dates_in_text("2028-3-1")[0].date, day(2028, 3, 1));
    }

    #[test]
    fn dates_day_first() {
        assert_eq!(dates_in_text("31/03/2028")[0].date, day(2028, 3, 31));
        assert_eq!(dates_in_text("31.03.2028")[0].date, day(2028, 3, 31));
        assert_eq!(dates_in_text("31-03-2028")[0].date, day(2028, 3, 31));
        assert_eq!(dates_in_text("3/4/2028")[0].date, day(2028, 4, 3));
        assert_eq!(
            dates_in_text("Exp: 01/12/2027 batch A")[0].date,
            day(2027, 12, 1)
        );
    }

    #[test]
    fn a_month_and_year_is_the_months_last_day() {
        assert_eq!(dates_in_text("03/2028")[0].date, day(2028, 3, 31));
        assert_eq!(dates_in_text("Exp 2/2028")[0].date, day(2028, 2, 29));
        assert_eq!(dates_in_text("31/03/2028").len(), 1);
    }

    #[test]
    fn dates_that_dont_exist_are_left_out() {
        assert!(dates_in_text("31/02/2028").is_empty());
        assert!(dates_in_text("2028-13-01").is_empty());
        assert!(dates_in_text("13/2028").is_empty());
        assert!(dates_in_text("24 months").is_empty());
        assert!(dates_in_text("12/34").is_empty());
    }

    #[test]
    fn dates_in_the_order_written() {
        let dates = dates_in_text("Made 2025-04-01, exp 31/03/2028 or 04/2028");
        let found: Vec<NaiveDate> = dates.iter().map(|date| date.date).collect();
        assert_eq!(
            found,
            vec![day(2025, 4, 1), day(2028, 3, 31), day(2028, 4, 30)]
        );
    }

    #[test]
    fn whole_months() {
        assert_eq!(whole_months_between(day(2026, 1, 15), day(2026, 1, 15)), 0);
        assert_eq!(whole_months_between(day(2026, 1, 15), day(2026, 2, 14)), 0);
        assert_eq!(whole_months_between(day(2026, 1, 15), day(2026, 2, 15)), 1);
        assert_eq!(whole_months_between(day(2026, 1, 15), day(2028, 1, 15)), 24);
        assert_eq!(whole_months_between(day(2026, 1, 15), day(2028, 1, 14)), 23);
        // A shorter month's last day completes the month.
        assert_eq!(whole_months_between(day(2026, 1, 31), day(2026, 2, 28)), 1);
        assert_eq!(whole_months_between(day(2026, 1, 31), day(2026, 2, 27)), 0);
        // Earlier dates count back, rounded down.
        assert_eq!(whole_months_between(day(2026, 3, 15), day(2026, 1, 15)), -2);
        assert_eq!(whole_months_between(day(2026, 3, 15), day(2026, 1, 20)), -2);
        assert_eq!(whole_months_between(day(2026, 3, 15), day(2026, 3, 14)), -1);
        assert_eq!(whole_months_between(day(2026, 3, 15), day(2026, 3, 1)), -1);
        assert_eq!(whole_months_between(day(2026, 3, 31), day(2026, 2, 28)), -1);
        assert_eq!(whole_months_between(day(2026, 3, 31), day(2026, 2, 27)), -2);
        // Counting back from a shorter month's last day agrees with counting forward.
        assert_eq!(whole_months_between(day(2026, 2, 28), day(2026, 1, 31)), -1);
        assert_eq!(whole_months_between(day(2026, 2, 28), day(2026, 1, 28)), -1);
        assert_eq!(whole_months_between(day(2026, 2, 28), day(2026, 1, 27)), -2);
    }
}
