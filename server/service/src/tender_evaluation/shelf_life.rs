//! A quote's shelf life and a tender line's required shelf life, in months, read from their
//! free text (spec/procurement/evaluation/rules.md, "Comparing quotes"). Either is `None`
//! when its text holds nothing that can be read.

use chrono::NaiveDate;
use regex::Regex;
use std::sync::LazyLock;
use util::{dates_in_text, periods_in_text, whole_months_between};

/// "shelf life", "shelf-life" or "shelflife", in any case.
static SHELF_LIFE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)shelf[\s-]*life").expect("the shelf life pattern is valid"));

/// What a sentence ends with: a full stop followed by a space, a semicolon or a new line. A
/// full stop inside a number ("1.5 years") doesn't end one.
static SENTENCE_END: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\.\s|[;\n]").expect("the sentence end pattern is valid"));

/// A quote's shelf life in whole months: to its expiry date from `today` when the text gives
/// one (negative once it has passed), otherwise the period it gives ("24 months").
pub fn offered_shelf_life_months(shelf_life: &str, today: NaiveDate) -> Option<i32> {
    if let Some(expiry) = dates_in_text(shelf_life).first() {
        return Some(whole_months_between(today, expiry.date));
    }
    periods_in_text(shelf_life)
        .first()
        .map(|period| period.whole_months())
}

/// The shelf life a tender line's supply conditions ask for, in whole months: the first period
/// in a sentence that names the shelf life, as in "Minimum 24 months shelf life on delivery".
/// A period in another sentence ("Delivery within 3 months") isn't the shelf life.
pub fn required_shelf_life_months(supply_conditions: &str) -> Option<i32> {
    SENTENCE_END
        .split(supply_conditions)
        .filter(|sentence| SHELF_LIFE.is_match(sentence))
        .find_map(|sentence| periods_in_text(sentence).first().map(|p| p.whole_months()))
}

#[cfg(test)]
mod test {
    use super::*;

    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 11, 25).unwrap()
    }

    #[test]
    fn a_shelf_life_as_a_period() {
        assert_eq!(offered_shelf_life_months("24 months", today()), Some(24));
        assert_eq!(offered_shelf_life_months("36m", today()), Some(36));
        assert_eq!(
            offered_shelf_life_months("2 years from manufacture", today()),
            Some(24)
        );
    }

    #[test]
    fn a_shelf_life_as_an_expiry_date_counts_from_today() {
        assert_eq!(offered_shelf_life_months("2028-11-25", today()), Some(24));
        assert_eq!(
            offered_shelf_life_months("Exp 24/11/2028", today()),
            Some(23)
        );
        assert_eq!(offered_shelf_life_months("03/2027", today()), Some(4));
        assert_eq!(offered_shelf_life_months("2026-10-25", today()), Some(-1));
    }

    #[test]
    fn an_expiry_date_comes_before_a_period() {
        assert_eq!(
            offered_shelf_life_months("24 months (exp 25/11/2027)", today()),
            Some(12)
        );
    }

    #[test]
    fn a_shelf_life_that_cant_be_read() {
        assert_eq!(offered_shelf_life_months("", today()), None);
        assert_eq!(offered_shelf_life_months("Long", today()), None);
        assert_eq!(offered_shelf_life_months("24", today()), None);
    }

    #[test]
    fn the_required_shelf_life_is_the_period_beside_the_words() {
        assert_eq!(
            required_shelf_life_months("Minimum 24 months shelf life on delivery"),
            Some(24)
        );
        assert_eq!(
            required_shelf_life_months("Shelf life of at least 2 years"),
            Some(24)
        );
        assert_eq!(required_shelf_life_months("SHELF-LIFE: 18 mths"), Some(18));
        assert_eq!(
            required_shelf_life_months("Remaining shelf life 1.5 years. Cold chain."),
            Some(18)
        );
    }

    #[test]
    fn a_period_in_another_sentence_isnt_the_shelf_life() {
        assert_eq!(
            required_shelf_life_months("Delivery within 3 months. At least 24 months shelf life."),
            Some(24)
        );
        assert_eq!(
            required_shelf_life_months("Delivery within 3 months; shelf life 12 months"),
            Some(12)
        );
        assert_eq!(
            required_shelf_life_months("Delivery within 3 months.\nLong shelf life"),
            None
        );
    }

    #[test]
    fn supply_conditions_with_no_shelf_life() {
        assert_eq!(required_shelf_life_months(""), None);
        assert_eq!(required_shelf_life_months("Store below 25°C"), None);
        assert_eq!(required_shelf_life_months("Delivery within 3 months"), None);
    }
}
