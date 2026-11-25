//! Comparing a tender line's quotes (spec/procurement/evaluation/rules.md, "Comparing
//! quotes"): each quote's figures in the store's currency, a line's lowest quote and the
//! supplier-name order. Ranking, the reports and the reads all work quotes out here, so they
//! agree on every figure.
//!
//! Each figure is worked out from the stored values and is never rounded: rounding is for
//! display only.

use std::cmp::Ordering;

use repository::{TenderQuoteEvaluationOutcome, TenderQuoteRow};

/// Two costs closer than this, relative to their size, are equal: a cost worked out through a
/// rate and a pack size can differ from an equal one in its last binary digit.
const RELATIVE_TOLERANCE: f64 = 1e-9;

/// A quote's figures. The ones in the store's currency are `None` when the tender has no rate
/// for the quote's currency; the unit costs are `None` too when the offered pack size isn't
/// more than 0.
#[derive(Clone, Debug, PartialEq)]
pub struct QuoteFigures {
    /// Offered pack size × offered number of packs, in units of the item.
    pub offered_quantity: f64,
    /// The rate the quote converts at: 1 in the store's own currency.
    pub rate: Option<f64>,
    /// Price per pack × the rate.
    pub price_per_pack_in_store_currency: Option<f64>,
    /// Price per pack in the store's currency ÷ offered pack size.
    pub unit_cost: Option<f64>,
    /// Unit cost × (1 + price adjustment ÷ 100).
    pub adjusted_unit_cost: Option<f64>,
    /// What quotes are compared on: the ranks, the lowest mark and whether the preferred
    /// quote is the cheapest. The unit cost, since the price adjustment isn't offered in v1
    /// (spec/procurement/evaluation/rules.md, "Adjusted price"). TO-DO: compare on the
    /// adjusted unit cost if the adjustment is offered again.
    pub compared_unit_cost: Option<f64>,
    /// Price per pack × offered number of packs.
    pub total_in_quote_currency: f64,
    /// Total in the quote's currency × the rate.
    pub total_in_store_currency: Option<f64>,
}

/// The quote's figures, converted at `rate`: 1 for the store's own currency, the tender's rate
/// for any other, or `None` when the tender has no rate for it.
pub fn quote_figures(quote: &TenderQuoteRow, rate: Option<f64>) -> QuoteFigures {
    let price_per_pack_in_store_currency = rate.map(|rate| quote.price_per_pack * rate);
    let unit_cost = price_per_pack_in_store_currency
        .filter(|_| quote.offered_pack_size > 0.0)
        .map(|price| price / quote.offered_pack_size);
    let adjusted_unit_cost =
        unit_cost.map(|cost| cost * (1.0 + quote.price_adjustment_percent / 100.0));
    let total_in_quote_currency = quote.price_per_pack * quote.offered_number_of_packs;

    QuoteFigures {
        offered_quantity: quote.offered_pack_size * quote.offered_number_of_packs,
        rate,
        price_per_pack_in_store_currency,
        unit_cost,
        adjusted_unit_cost,
        compared_unit_cost: unit_cost,
        total_in_quote_currency,
        total_in_store_currency: rate.map(|rate| total_in_quote_currency * rate),
    }
}

/// The rate a quote in `currency_id` converts at: 1 in the store's (home) currency, otherwise
/// the tender's rate for it, if it has one.
pub fn store_currency_rate(
    currency_id: &str,
    home_currency_id: Option<&str>,
    tender_rate: impl FnOnce(&str) -> Option<f64>,
) -> Option<f64> {
    if home_currency_id == Some(currency_id) {
        return Some(1.0);
    }
    tender_rate(currency_id)
}

/// Whether two costs are equal, allowing for how they were worked out.
pub fn costs_equal(a: f64, b: f64) -> bool {
    (a - b).abs() <= RELATIVE_TOLERANCE * a.abs().max(b.abs())
}

/// A quote as comparing needs it: its id, outcome and compared unit cost.
pub trait ComparedQuote {
    fn quote_id(&self) -> &str;
    fn evaluation_outcome(&self) -> TenderQuoteEvaluationOutcome;
    fn compared_unit_cost(&self) -> Option<f64>;
}

/// The ids of a line's lowest quotes: those with the lowest compared unit cost among the
/// quotes that aren't disqualified. None when fewer than two quotes aren't disqualified, or
/// when one of them can't be costed (the tender has no rate for its currency), since then the
/// lowest can't be told. Quotes with equal lowest costs are all lowest.
pub fn lowest_quote_ids<Q: ComparedQuote>(quotes: &[Q]) -> Vec<String> {
    let in_the_running: Vec<&Q> = quotes
        .iter()
        .filter(|quote| quote.evaluation_outcome() != TenderQuoteEvaluationOutcome::Disqualified)
        .collect();
    if in_the_running.len() < 2 {
        return Vec::new();
    }
    let Some(costs) = in_the_running
        .iter()
        .map(|quote| quote.compared_unit_cost())
        .collect::<Option<Vec<f64>>>()
    else {
        return Vec::new();
    };
    let lowest = costs.iter().copied().fold(f64::INFINITY, f64::min);
    in_the_running
        .iter()
        .zip(costs)
        .filter(|(_, cost)| costs_equal(*cost, lowest))
        .map(|(quote, _)| quote.quote_id().to_string())
        .collect()
}

/// What the supplier-name order sorts a quote by.
pub struct SupplierNameKey<'a> {
    pub supplier_name: &'a str,
    pub supplier_name_id: &'a str,
    pub manufacturer: &'a str,
    pub brand_name: Option<&'a str>,
    pub quote_id: &'a str,
}

/// The supplier-name order: by supplier name, A to Z, with a supplier's own quotes by
/// manufacturer, A to Z, then brand name, A to Z (a quote with no brand first). Quotes alike
/// in all of these are in quote id order, so the order never changes between two readings.
/// Names compare without regard to case.
pub fn supplier_name_order(a: &SupplierNameKey, b: &SupplierNameKey) -> Ordering {
    compare_text(a.supplier_name, b.supplier_name)
        .then_with(|| a.supplier_name_id.cmp(b.supplier_name_id))
        .then_with(|| compare_text(a.manufacturer, b.manufacturer))
        .then_with(|| compare_text(a.brand_name.unwrap_or(""), b.brand_name.unwrap_or("")))
        .then_with(|| a.quote_id.cmp(b.quote_id))
}

/// Text compared without regard to case.
pub fn compare_text(a: &str, b: &str) -> Ordering {
    a.to_lowercase().cmp(&b.to_lowercase())
}

#[cfg(test)]
mod test {
    use repository::mock::currency_a;

    use super::*;

    fn quote(price_per_pack: f64, pack_size: f64, packs: f64, adjustment: f64) -> TenderQuoteRow {
        TenderQuoteRow {
            id: "quote".to_string(),
            price_per_pack,
            offered_pack_size: pack_size,
            offered_number_of_packs: packs,
            price_adjustment_percent: adjustment,
            currency_id: currency_a().id,
            ..Default::default()
        }
    }

    #[test]
    fn figures_from_the_stored_values() {
        // 12.5 per pack of 20, 8 packs, at 0.6, with 10% added.
        let figures = quote_figures(&quote(12.5, 20.0, 8.0, 10.0), Some(0.6));

        // covers: OMS-REG-PRCM-EVL-02.5
        assert_eq!(figures.offered_quantity, 160.0);
        // covers: OMS-REG-PRCM-EVL-02.1
        assert_eq!(figures.price_per_pack_in_store_currency, Some(12.5 * 0.6));
        // covers: OMS-REG-PRCM-EVL-02.2
        assert_eq!(figures.unit_cost, Some(12.5 * 0.6 / 20.0));
        assert_eq!(figures.adjusted_unit_cost, Some(12.5 * 0.6 / 20.0 * 1.1));
        // covers: OMS-REG-PRCM-EVL-02.12
        assert_eq!(figures.total_in_quote_currency, 100.0);
        // covers: OMS-REG-PRCM-EVL-02.3
        assert_eq!(figures.total_in_store_currency, Some(12.5 * 8.0 * 0.6));
        assert_eq!(figures.rate, Some(0.6));
    }

    #[test]
    fn figures_are_not_rounded() {
        // 1 ÷ 3 per unit stays a third, not 0.33.
        let figures = quote_figures(&quote(1.0, 3.0, 1.0, 0.0), Some(1.0));
        assert_eq!(figures.unit_cost, Some(1.0 / 3.0));
    }

    #[test]
    fn a_negative_adjustment_lowers_the_adjusted_unit_cost_only() {
        let figures = quote_figures(&quote(10.0, 10.0, 2.0, -25.0), Some(1.0));
        assert_eq!(figures.unit_cost, Some(1.0));
        assert_eq!(figures.adjusted_unit_cost, Some(0.75));
        assert_eq!(figures.total_in_store_currency, Some(20.0));
    }

    #[test]
    fn no_rate_leaves_the_store_currency_figures_empty() {
        let figures = quote_figures(&quote(12.5, 20.0, 8.0, 0.0), None);
        assert_eq!(figures.offered_quantity, 160.0);
        assert_eq!(figures.total_in_quote_currency, 100.0);
        assert_eq!(figures.price_per_pack_in_store_currency, None);
        assert_eq!(figures.unit_cost, None);
        assert_eq!(figures.adjusted_unit_cost, None);
        assert_eq!(figures.total_in_store_currency, None);
    }

    #[test]
    fn no_pack_size_leaves_the_unit_costs_empty() {
        let figures = quote_figures(&quote(12.5, 0.0, 8.0, 0.0), Some(1.0));
        assert_eq!(figures.price_per_pack_in_store_currency, Some(12.5));
        assert_eq!(figures.unit_cost, None);
        assert_eq!(figures.adjusted_unit_cost, None);
    }

    #[test]
    fn the_home_currency_converts_at_1() {
        let no_tender_rate = |_: &str| -> Option<f64> { panic!("the home currency has no rate") };
        // covers: OMS-REG-PRCM-EVL-02.4
        assert_eq!(
            store_currency_rate("home", Some("home"), no_tender_rate),
            Some(1.0)
        );
        assert_eq!(
            store_currency_rate("usd", Some("home"), |_| Some(1.6)),
            Some(1.6)
        );
        assert_eq!(store_currency_rate("usd", Some("home"), |_| None), None);
    }

    struct Compared(&'static str, TenderQuoteEvaluationOutcome, Option<f64>);

    impl ComparedQuote for Compared {
        fn quote_id(&self) -> &str {
            self.0
        }
        fn evaluation_outcome(&self) -> TenderQuoteEvaluationOutcome {
            self.1
        }
        fn compared_unit_cost(&self) -> Option<f64> {
            self.2
        }
    }

    use TenderQuoteEvaluationOutcome::{Acceptable, Disqualified, NotEvaluated};

    #[test]
    fn the_lowest_quote() {
        // covers: OMS-REG-PRCM-EVL-02.7
        assert_eq!(
            lowest_quote_ids(&[
                Compared("a", NotEvaluated, Some(2.0)),
                Compared("b", Acceptable, Some(1.5)),
                Compared("c", NotEvaluated, Some(3.0)),
            ]),
            vec!["b"]
        );

        // covers: OMS-REG-PRCM-EVL-02.8
        assert_eq!(
            lowest_quote_ids(&[
                Compared("a", Disqualified, Some(0.5)),
                Compared("b", Acceptable, Some(1.5)),
                Compared("c", NotEvaluated, Some(3.0)),
            ]),
            vec!["b"]
        );

        // Equal lowest costs are all lowest, even worked out differently.
        assert_eq!(
            lowest_quote_ids(&[
                Compared("a", Acceptable, Some(0.1 + 0.2)),
                Compared("b", NotEvaluated, Some(0.3)),
                Compared("c", NotEvaluated, Some(3.0)),
            ]),
            vec!["a", "b"]
        );
    }

    #[test]
    fn fewer_than_two_in_the_running_have_no_lowest() {
        // covers: OMS-REG-PRCM-EVL-02.9
        assert!(lowest_quote_ids(&[Compared("a", Acceptable, Some(1.0))]).is_empty());
        assert!(
            lowest_quote_ids(&[
                Compared("a", Acceptable, Some(2.0)),
                Compared("b", Disqualified, Some(1.0)),
                Compared("c", Disqualified, Some(0.5)),
            ])
            .is_empty()
        );
        assert!(lowest_quote_ids::<Compared>(&[]).is_empty());
    }

    #[test]
    fn a_quote_that_cant_be_costed_leaves_no_lowest() {
        assert!(
            lowest_quote_ids(&[
                Compared("a", Acceptable, Some(2.0)),
                Compared("b", NotEvaluated, None),
            ])
            .is_empty()
        );
        // A disqualified one doesn't matter.
        assert_eq!(
            lowest_quote_ids(&[
                Compared("a", Acceptable, Some(2.0)),
                Compared("b", NotEvaluated, Some(1.0)),
                Compared("c", Disqualified, None),
            ]),
            vec!["b"]
        );
    }

    #[test]
    fn the_supplier_name_order() {
        let key = |supplier: &'static str,
                   manufacturer: &'static str,
                   brand: Option<&'static str>,
                   id: &'static str| SupplierNameKey {
            supplier_name: supplier,
            supplier_name_id: supplier,
            manufacturer,
            brand_name: brand,
            quote_id: id,
        };
        let mut keys = [
            key("zeta", "Alpha", None, "1"),
            key("Beta", "Mfr B", Some("brand"), "2"),
            key("beta", "mfr a", Some("Zed"), "3"),
            key("beta", "mfr a", Some("able"), "4"),
            key("beta", "mfr a", None, "6"),
            key("beta", "mfr a", None, "5"),
        ];
        keys.sort_by(supplier_name_order);
        let ids: Vec<&str> = keys.iter().map(|key| key.quote_id).collect();
        // "Beta" and "beta" are different suppliers with names equal but for case: each
        // supplier's quotes stay together. Then manufacturer, brand (none first), quote id.
        assert_eq!(ids, vec!["2", "5", "6", "4", "3", "1"]);
    }
}
