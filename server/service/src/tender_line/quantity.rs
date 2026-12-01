//! A tender line's quantity (spec/procurement/items/rules.md, "Quantity"): a line is saved with
//! no quantity, a pack size only, packs of a pack size, or a total quantity only.

/// A quantity as it is entered: any of the three values may be missing.
#[derive(PartialEq, Debug, Clone, Copy, Default)]
pub struct TenderLineQuantityInput {
    pub pack_size: Option<f64>,
    /// A number, so a fractional number of packs reaches the check and is rejected.
    pub number_of_packs: Option<f64>,
    /// Worked out from the pack size and number of packs when both are given; a total given
    /// with them must agree, and the worked-out one is saved.
    pub total_quantity: Option<f64>,
}

/// A quantity in one of the four states a line is saved in, as its columns hold it.
#[derive(PartialEq, Debug, Clone, Copy, Default)]
pub struct TenderLineQuantity {
    pub pack_size: Option<f64>,
    pub number_of_packs: Option<i32>,
    pub total_quantity: Option<f64>,
}

/// Why a quantity can't be saved.
#[derive(PartialEq, Debug, Clone, Copy)]
pub enum TenderLineQuantityError {
    /// The pack size must be greater than zero.
    PackSizeNotPositive,
    /// The number of packs must be greater than zero.
    NumberOfPacksNotPositive,
    /// The number of packs must be a whole number.
    NumberOfPacksNotWhole,
    /// The number of packs, or the total they make with the pack size, is more than a line
    /// can hold.
    NumberOfPacksTooLarge,
    /// The total quantity must be greater than zero.
    TotalQuantityNotPositive,
    /// A line with no pack size has no number of packs.
    NumberOfPacksWithoutPackSize,
    /// A line with a pack size and a total has a number of packs too.
    TotalQuantityWithoutNumberOfPacks,
    /// The total of a line with packs is the pack size × the number of packs.
    TotalQuantityDoesNotMatchPacks,
}

/// Greater than zero, and a number: NaN isn't.
fn positive(value: f64) -> bool {
    value > 0.0
}

/// Two quantities that differ by less than a millionth of their size count as equal, so a
/// total sent as 1.1 for 11 packs of 0.1 matches.
fn same_quantity(a: f64, b: f64) -> bool {
    (a - b).abs() <= 1e-6 * a.abs().max(b.abs()).max(1.0)
}

/// Rounds a worked-out total to a billionth, so the binary noise of a fractional pack size
/// (7 × 0.1 is 0.7000000000000001) isn't saved. `None` when the total isn't a finite number.
fn round_total(total: f64) -> Option<f64> {
    let rounded = (total * 1e9).round() / 1e9;
    rounded.is_finite().then_some(rounded)
}

impl TenderLineQuantityInput {
    pub fn validate(self) -> Result<TenderLineQuantity, TenderLineQuantityError> {
        use TenderLineQuantityError as Error;

        let TenderLineQuantityInput {
            pack_size,
            number_of_packs,
            total_quantity,
        } = self;

        if pack_size.is_some_and(|pack_size| !positive(pack_size)) {
            return Err(Error::PackSizeNotPositive);
        }
        let number_of_packs = match number_of_packs {
            None => None,
            Some(packs) if !positive(packs) => return Err(Error::NumberOfPacksNotPositive),
            Some(packs) if packs.fract() != 0.0 => return Err(Error::NumberOfPacksNotWhole),
            Some(packs) if packs > i32::MAX as f64 => return Err(Error::NumberOfPacksTooLarge),
            Some(packs) => Some(packs as i32),
        };
        if total_quantity.is_some_and(|total| !positive(total)) {
            return Err(Error::TotalQuantityNotPositive);
        }

        match (pack_size, number_of_packs, total_quantity) {
            (None, Some(_), _) => Err(Error::NumberOfPacksWithoutPackSize),
            (Some(_), None, Some(_)) => Err(Error::TotalQuantityWithoutNumberOfPacks),
            (Some(pack_size), Some(packs), total) => {
                let worked_out =
                    round_total(pack_size * packs as f64).ok_or(Error::NumberOfPacksTooLarge)?;
                // A given total only has to agree with the packs: the worked-out one is saved,
                // so the three can't disagree.
                if total.is_some_and(|total| !same_quantity(total, worked_out)) {
                    return Err(Error::TotalQuantityDoesNotMatchPacks);
                }
                Ok(TenderLineQuantity {
                    pack_size: Some(pack_size),
                    number_of_packs: Some(packs),
                    total_quantity: Some(worked_out),
                })
            }
            (pack_size, None, total_quantity) => Ok(TenderLineQuantity {
                pack_size,
                number_of_packs: None,
                total_quantity,
            }),
        }
    }
}

#[cfg(test)]
mod test {
    use super::{TenderLineQuantity, TenderLineQuantityError as Error, TenderLineQuantityInput};

    fn input(
        pack_size: Option<f64>,
        number_of_packs: Option<f64>,
        total_quantity: Option<f64>,
    ) -> TenderLineQuantityInput {
        TenderLineQuantityInput {
            pack_size,
            number_of_packs,
            total_quantity,
        }
    }

    #[test]
    fn tender_line_quantity_states() {
        // covers: OMS-REG-PRCM-ITM-03.1
        assert_eq!(
            input(Some(10.0), Some(3.0), Some(30.0)).validate(),
            Ok(TenderLineQuantity {
                pack_size: Some(10.0),
                number_of_packs: Some(3),
                total_quantity: Some(30.0),
            })
        );
        // covers: OMS-REG-PRCM-ITM-03.7
        assert_eq!(
            input(Some(2.5), Some(4.0), None).validate(),
            Ok(TenderLineQuantity {
                pack_size: Some(2.5),
                number_of_packs: Some(4),
                total_quantity: Some(10.0),
            })
        );
        // A fractional pack size: 11 packs of 0.1 is a total of 1.1.
        assert_eq!(
            input(Some(0.1), Some(11.0), Some(1.1))
                .validate()
                .map(|quantity| quantity.number_of_packs),
            Ok(Some(11))
        );
        // The saved total is the product without binary noise: 7 × 0.1 is 0.7, not
        // 0.7000000000000001, whether the total is worked out or given.
        let saved_total =
            |pack_size, packs, total| input(Some(pack_size), Some(packs), total).validate();
        for total in [None, Some(0.7), Some(0.7000000000000001)] {
            assert_eq!(
                saved_total(0.1, 7.0, total).map(|quantity| quantity.total_quantity),
                Ok(Some(0.7))
            );
        }
        // A given total that agrees within tolerance is replaced by the worked-out one.
        assert_eq!(
            saved_total(10.0, 3.0, Some(30.00002)).map(|quantity| quantity.total_quantity),
            Ok(Some(30.0))
        );
        assert_eq!(
            saved_total(1.0, 1_000_000.0, Some(1_000_000.9))
                .map(|quantity| quantity.total_quantity),
            Ok(Some(1_000_000.0))
        );
        // covers: OMS-REG-PRCM-ITM-03.2
        assert_eq!(
            input(None, None, Some(250.0)).validate(),
            Ok(TenderLineQuantity {
                pack_size: None,
                number_of_packs: None,
                total_quantity: Some(250.0),
            })
        );
        // covers: OMS-REG-PRCM-ITM-03.19
        assert_eq!(
            input(None, None, None).validate(),
            Ok(TenderLineQuantity::default())
        );
        // covers: OMS-REG-PRCM-ITM-03.20
        assert_eq!(
            input(Some(10.0), None, None).validate(),
            Ok(TenderLineQuantity {
                pack_size: Some(10.0),
                number_of_packs: None,
                total_quantity: None,
            })
        );
    }

    #[test]
    fn tender_line_quantity_rejections() {
        // covers: OMS-REG-PRCM-ITM-03.8
        assert_eq!(
            input(Some(10.0), Some(2.5), None).validate(),
            Err(Error::NumberOfPacksNotWhole)
        );
        // covers: OMS-REG-PRCM-ITM-03.9
        for value in [0.0, -1.0] {
            assert_eq!(
                input(Some(value), Some(1.0), None).validate(),
                Err(Error::PackSizeNotPositive)
            );
            assert_eq!(
                input(Some(10.0), Some(value), None).validate(),
                Err(Error::NumberOfPacksNotPositive)
            );
            assert_eq!(
                input(None, None, Some(value)).validate(),
                Err(Error::TotalQuantityNotPositive)
            );
        }
        // covers: OMS-REG-PRCM-ITM-03.15
        assert_eq!(
            input(None, Some(3.0), None).validate(),
            Err(Error::NumberOfPacksWithoutPackSize)
        );
        assert_eq!(
            input(None, Some(3.0), Some(30.0)).validate(),
            Err(Error::NumberOfPacksWithoutPackSize)
        );
        // Every state outside the four is rejected.
        assert_eq!(
            input(Some(10.0), None, Some(30.0)).validate(),
            Err(Error::TotalQuantityWithoutNumberOfPacks)
        );
        assert_eq!(
            input(Some(10.0), Some(3.0), Some(31.0)).validate(),
            Err(Error::TotalQuantityDoesNotMatchPacks)
        );
        assert_eq!(
            input(Some(1.0), Some(i32::MAX as f64 + 1.0), None).validate(),
            Err(Error::NumberOfPacksTooLarge)
        );
        // A total that overflows isn't a quantity, whatever total is given with it.
        for total in [None, Some(5.0), Some(f64::MAX)] {
            assert_eq!(
                input(Some(1e308), Some(10.0), total).validate(),
                Err(Error::NumberOfPacksTooLarge)
            );
        }
    }
}
