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

/// What ends a sentence: a semicolon, a new line, or a full stop followed by a space and a
/// capital letter. A full stop inside a number ("1.5 years") or after an abbreviation ("min.
/// 24 months") doesn't end one.
static SENTENCE_END: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[;\n]|\.\s+\p{Lu}").expect("the sentence end pattern is valid"));

/// A quote's shelf life in whole months: to its expiry date from `today` (the user's date)
/// when the text gives one, rounded down so it is negative once the date has passed; otherwise
/// the period it gives ("24 months"). Of several dates the latest is the expiry, since a
/// supplier may give the manufacture date too ("Mfg 01/2026, Exp 12/2028").
pub fn offered_shelf_life_months(shelf_life: &str, today: NaiveDate) -> Option<i32> {
    if let Some(expiry) = dates_in_text(shelf_life).iter().map(|date| date.date).max() {
        return Some(whole_months_between(today, expiry));
    }
    periods_in_text(shelf_life)
        .first()
        .map(|period| period.whole_months())
}

/// The shelf life a tender line's supply conditions ask for, in whole months: the first period
/// in a sentence that names the shelf life, as in "Minimum 24 months shelf life on delivery".
/// A period in another sentence ("Delivery within 3 months") isn't the shelf life.
pub fn required_shelf_life_months(supply_conditions: &str) -> Option<i32> {
    sentences(supply_conditions)
        .into_iter()
        .filter(|sentence| SHELF_LIFE.is_match(sentence))
        .find_map(|sentence| periods_in_text(sentence).first().map(|p| p.whole_months()))
}

/// The text's sentences. A capital letter after a full stop starts the next one.
fn sentences(text: &str) -> Vec<&str> {
    let mut sentences = Vec::new();
    let mut start = 0;
    for end in SENTENCE_END.find_iter(text) {
        sentences.push(&text[start..end.start()]);
        start = match end.as_str().chars().last() {
            Some(capital) if end.as_str().starts_with('.') => end.end() - capital.len_utf8(),
            _ => end.end(),
        };
    }
    sentences.push(&text[start..]);
    sentences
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
        // Passed by less than a month is still negative.
        assert_eq!(offered_shelf_life_months("2026-11-10", today()), Some(-1));
    }

    #[test]
    fn of_several_dates_the_latest_is_the_expiry() {
        assert_eq!(
            offered_shelf_life_months("Mfg 01/2026, Exp 11/2028", today()),
            Some(24)
        );
        assert_eq!(
            offered_shelf_life_months("Exp 30/11/2028 (made 01/06/2026)", today()),
            Some(24)
        );
    }

    #[test]
    fn an_expiry_date_counts_from_the_users_date() {
        let the_day_before = NaiveDate::from_ymd_opt(2026, 11, 24).unwrap();
        assert_eq!(
            offered_shelf_life_months("25/11/2028", the_day_before),
            Some(24)
        );
        assert_eq!(offered_shelf_life_months("25/11/2028", today()), Some(24));
        let the_day_after = NaiveDate::from_ymd_opt(2026, 11, 26).unwrap();
        assert_eq!(
            offered_shelf_life_months("25/11/2028", the_day_after),
            Some(23)
        );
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
    fn an_abbreviation_doesnt_end_the_sentence() {
        assert_eq!(
            required_shelf_life_months("Shelf life: min. 24 months"),
            Some(24)
        );
        assert_eq!(
            required_shelf_life_months("Shelf life approx. 2 years, e.g. from manufacture"),
            Some(24)
        );
        assert_eq!(
            required_shelf_life_months("Delivery within 3 months. Shelf life min. 18 months."),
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
