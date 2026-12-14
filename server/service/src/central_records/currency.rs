use crate::{
    currency::{UpsertCurrencyError, currency_errors, home_currencies, upsert_currency_unchecked},
    service_provider::ServiceContext,
};
use chrono::NaiveDate;
use repository::{
    CurrencyRow, CurrencyRowRepository, CurrencyUser, RepositoryError, StorageConnection,
};

pub struct InsertCurrency {
    pub id: String,
    pub code: String,
    pub rate: f64,
    pub is_home_currency: bool,
    /// The date in the user's time zone, which `date_updated` is set to.
    pub today: NaiveDate,
}

/// `None` keeps the saved value.
pub struct UpdateCurrency {
    pub id: String,
    pub code: Option<String>,
    pub rate: Option<f64>,
    pub is_home_currency: Option<bool>,
    /// A currency is never deleted, as invoices and orders are valued in it: it's made inactive.
    pub is_active: Option<bool>,
    /// The date in the user's time zone, which `date_updated` is set to.
    pub today: NaiveDate,
}

#[derive(Debug, PartialEq)]
pub enum SaveCurrencyError {
    CurrencyAlreadyExists,
    CurrencyDoesNotExist,
    /// The first rule the currency breaks, in the order `currency_errors` checks them.
    Rule(UpsertCurrencyError),
    /// Making this currency the home currency takes the flag from `home_id`, which records are
    /// valued in, so it must stay the home currency.
    HomeCurrencyCannotMove {
        home_id: String,
        user: CurrencyUser,
    },
    /// The save would leave no home currency. Another currency is made the home currency instead,
    /// which takes the flag from this one.
    NoHomeCurrency,
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveCurrencyError {
    fn from(error: RepositoryError) -> Self {
        SaveCurrencyError::DatabaseError(error)
    }
}

/// Every currency, inactive ones too, by code.
pub fn currencies(ctx: &ServiceContext) -> Result<Vec<CurrencyRow>, RepositoryError> {
    CurrencyRowRepository::new(&ctx.connection).find_all()
}

/// Saved active. As the import does after a whole sheet, each save leaves exactly one home
/// currency: see `save`.
pub fn insert_currency(
    ctx: &ServiceContext,
    input: InsertCurrency,
) -> Result<CurrencyRow, SaveCurrencyError> {
    ctx.connection
        .transaction_sync(|connection| {
            if CurrencyRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveCurrencyError::CurrencyAlreadyExists);
            }
            let InsertCurrency {
                id,
                code,
                rate,
                is_home_currency,
                today,
            } = input;
            let currency = CurrencyRow {
                id,
                code,
                rate,
                is_home_currency,
                date_updated: None,
                is_active: true,
            };
            save(connection, currency, None, today)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_currency(
    ctx: &ServiceContext,
    input: UpdateCurrency,
) -> Result<CurrencyRow, SaveCurrencyError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) = CurrencyRowRepository::new(connection).find_one_by_id(&input.id)?
            else {
                return Err(SaveCurrencyError::CurrencyDoesNotExist);
            };
            let UpdateCurrency {
                id: _,
                code,
                rate,
                is_home_currency,
                is_active,
                today,
            } = input;
            let currency = CurrencyRow {
                id: saved.id.clone(),
                code: code.unwrap_or_else(|| saved.code.clone()),
                rate: rate.unwrap_or(saved.rate),
                is_home_currency: is_home_currency.unwrap_or(saved.is_home_currency),
                date_updated: saved.date_updated,
                is_active: is_active.unwrap_or(saved.is_active),
            };
            save(connection, currency, Some(saved), today)
        })
        .map_err(|error| error.to_inner_error())
}

/// Checks `currency` against the table's rules and saves it. The import holds "exactly one home
/// currency" once its whole sheet is saved; a single save holds it like this:
/// - a currency made the home currency takes the flag from the one that had it, which is saved
///   too, unless records are valued in that one (`HomeCurrencyCannotMove`);
/// - a save that leaves no home currency is refused (`NoHomeCurrency`). That includes a save on a
///   server with no home currency yet, so the first currency added is the home currency.
fn save(
    connection: &StorageConnection,
    currency: CurrencyRow,
    saved: Option<CurrencyRow>,
    today: NaiveDate,
) -> Result<CurrencyRow, SaveCurrencyError> {
    if let Some(error) = currency_errors(connection, &currency, saved.as_ref())?
        .into_iter()
        .next()
    {
        return Err(SaveCurrencyError::Rule(error));
    }
    let was_home = saved.as_ref().is_some_and(|saved| saved.is_home_currency);
    if currency.is_home_currency && !was_home {
        for home in home_currencies(connection)? {
            if home.id == currency.id {
                continue;
            }
            let previous = CurrencyRow {
                is_home_currency: false,
                ..home.clone()
            };
            if let Some(error) = currency_errors(connection, &previous, Some(&home))?
                .into_iter()
                .next()
            {
                return Err(match error {
                    UpsertCurrencyError::HomeCurrencyInUse(user) => {
                        SaveCurrencyError::HomeCurrencyCannotMove {
                            home_id: home.id,
                            user,
                        }
                    }
                    error => SaveCurrencyError::Rule(error),
                });
            }
            upsert_currency_unchecked(connection, &previous, today)?;
        }
    }
    upsert_currency_unchecked(connection, &currency, today)?;
    if home_currencies(connection)?.is_empty() {
        return Err(SaveCurrencyError::NoHomeCurrency);
    }
    Ok(CurrencyRow {
        date_updated: Some(today),
        ..currency
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::test_helpers::{changelog_mark, context, logged_since};
    use repository::{
        ChangelogTableName, PurchaseOrderRow, PurchaseOrderRowRepository, RowActionType,
        mock::{MockDataInserts, mock_purchase_order_a},
    };

    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, 14).unwrap()
    }

    fn currency(id: &str, code: &str, rate: f64, is_home_currency: bool) -> InsertCurrency {
        InsertCurrency {
            id: id.to_string(),
            code: code.to_string(),
            rate,
            is_home_currency,
            today: today(),
        }
    }

    fn update(id: &str) -> UpdateCurrency {
        UpdateCurrency {
            id: id.to_string(),
            code: None,
            rate: None,
            is_home_currency: None,
            is_active: None,
            today: today(),
        }
    }

    fn homes(ctx: &ServiceContext) -> Vec<String> {
        currencies(ctx)
            .unwrap()
            .into_iter()
            .filter(|currency| currency.is_home_currency)
            .map(|currency| currency.id)
            .collect()
    }

    #[actix_rt::test]
    async fn a_new_currency_is_saved_active_dated_and_logged_for_sync() {
        let ctx = context("central_records_currency_insert", MockDataInserts::none()).await;
        let mark = changelog_mark(&ctx.connection);

        let usd = insert_currency(&ctx, currency("usd", "USD", 1.0, true)).unwrap();

        let expected = CurrencyRow {
            id: "usd".to_string(),
            code: "USD".to_string(),
            rate: 1.0,
            is_home_currency: true,
            date_updated: Some(today()),
            is_active: true,
        };
        assert_eq!(usd, expected);
        assert_eq!(
            CurrencyRowRepository::new(&ctx.connection)
                .find_one_by_id("usd")
                .unwrap(),
            Some(expected)
        );
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::Currency,
                "usd".to_string(),
                RowActionType::Upsert
            )]
        );
        assert_eq!(
            insert_currency(&ctx, currency("usd", "USD", 1.0, true)),
            Err(SaveCurrencyError::CurrencyAlreadyExists)
        );
    }

    #[actix_rt::test]
    async fn an_update_changes_only_what_it_is_given() {
        let ctx = context("central_records_currency_update", MockDataInserts::none()).await;
        insert_currency(&ctx, currency("usd", "USD", 1.0, true)).unwrap();
        insert_currency(&ctx, currency("nzd", "NZD", 1.6, false)).unwrap();

        let changed = update_currency(
            &ctx,
            UpdateCurrency {
                rate: Some(1.7),
                ..update("nzd")
            },
        )
        .unwrap();
        assert_eq!(changed.code, "NZD");
        assert_eq!(changed.rate, 1.7);
        assert!(!changed.is_home_currency);
        assert!(changed.is_active);

        let inactive = update_currency(
            &ctx,
            UpdateCurrency {
                is_active: Some(false),
                ..update("nzd")
            },
        )
        .unwrap();
        assert_eq!(inactive.rate, 1.7);
        assert!(!inactive.is_active);

        assert_eq!(
            update_currency(&ctx, update("missing")),
            Err(SaveCurrencyError::CurrencyDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn the_import_rules_apply_and_a_refused_save_changes_nothing() {
        let ctx = context("central_records_currency_rules", MockDataInserts::none()).await;
        insert_currency(&ctx, currency("usd", "USD", 1.0, true)).unwrap();
        let mark = changelog_mark(&ctx.connection);

        for (input, error) in [
            (
                currency("a", " ", 1.0, false),
                UpsertCurrencyError::CodeRequired,
            ),
            (
                currency("a", "Dollar", 1.0, false),
                UpsertCurrencyError::CodeInvalid,
            ),
            (
                currency("a", "NZD", 0.0, false),
                UpsertCurrencyError::RateNotPositive,
            ),
            (
                currency("a", "NZD", 1.6, true),
                UpsertCurrencyError::HomeRateNotOne,
            ),
            (
                currency("a", "USD", 1.0, false),
                UpsertCurrencyError::DuplicateCode {
                    other_id: "usd".to_string(),
                },
            ),
        ] {
            assert_eq!(
                insert_currency(&ctx, input),
                Err(SaveCurrencyError::Rule(error))
            );
        }
        assert_eq!(
            update_currency(
                &ctx,
                UpdateCurrency {
                    is_active: Some(false),
                    ..update("usd")
                }
            ),
            Err(SaveCurrencyError::Rule(
                UpsertCurrencyError::HomeCurrencyInactive
            ))
        );
        assert_eq!(currencies(&ctx).unwrap().len(), 1);
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }

    #[actix_rt::test]
    async fn making_a_currency_the_home_currency_takes_the_flag_from_the_last_one() {
        let ctx = context(
            "central_records_currency_move_home",
            MockDataInserts::none(),
        )
        .await;
        insert_currency(&ctx, currency("usd", "USD", 1.0, true)).unwrap();
        insert_currency(&ctx, currency("nzd", "NZD", 1.0, false)).unwrap();
        let mark = changelog_mark(&ctx.connection);

        update_currency(
            &ctx,
            UpdateCurrency {
                is_home_currency: Some(true),
                ..update("nzd")
            },
        )
        .unwrap();

        assert_eq!(homes(&ctx), vec!["nzd"]);
        let mut logged = logged_since(&ctx.connection, mark);
        logged.sort_by(|a, b| a.1.cmp(&b.1));
        assert_eq!(
            logged,
            [
                (
                    ChangelogTableName::Currency,
                    "nzd".to_string(),
                    RowActionType::Upsert
                ),
                (
                    ChangelogTableName::Currency,
                    "usd".to_string(),
                    RowActionType::Upsert
                ),
            ]
        );

        // A new currency can take it too.
        insert_currency(&ctx, currency("aud", "AUD", 1.0, true)).unwrap();
        assert_eq!(homes(&ctx), vec!["aud"]);
    }

    #[actix_rt::test]
    async fn a_home_currency_records_are_valued_in_keeps_the_flag() {
        let ctx = context(
            "central_records_currency_home_in_use",
            MockDataInserts::none().names().stores(),
        )
        .await;
        insert_currency(&ctx, currency("usd", "USD", 1.0, true)).unwrap();
        insert_currency(&ctx, currency("nzd", "NZD", 1.0, false)).unwrap();
        PurchaseOrderRowRepository::new(&ctx.connection)
            .upsert_one(&PurchaseOrderRow {
                currency_id: Some("usd".to_string()),
                ..mock_purchase_order_a()
            })
            .unwrap();
        let mark = changelog_mark(&ctx.connection);

        assert_eq!(
            update_currency(
                &ctx,
                UpdateCurrency {
                    is_home_currency: Some(true),
                    ..update("nzd")
                }
            ),
            Err(SaveCurrencyError::HomeCurrencyCannotMove {
                home_id: "usd".to_string(),
                user: CurrencyUser::PurchaseOrder
            })
        );
        assert_eq!(
            update_currency(
                &ctx,
                UpdateCurrency {
                    is_home_currency: Some(false),
                    ..update("usd")
                }
            ),
            Err(SaveCurrencyError::Rule(
                UpsertCurrencyError::HomeCurrencyInUse(CurrencyUser::PurchaseOrder)
            ))
        );
        assert_eq!(homes(&ctx), vec!["usd"]);
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }

    #[actix_rt::test]
    async fn a_save_never_leaves_no_home_currency() {
        let ctx = context("central_records_currency_no_home", MockDataInserts::none()).await;

        // The first currency is the home currency.
        assert_eq!(
            insert_currency(&ctx, currency("nzd", "NZD", 1.6, false)),
            Err(SaveCurrencyError::NoHomeCurrency)
        );
        assert!(currencies(&ctx).unwrap().is_empty());
        insert_currency(&ctx, currency("usd", "USD", 1.0, true)).unwrap();

        // Unflagged rather than replaced.
        assert_eq!(
            update_currency(
                &ctx,
                UpdateCurrency {
                    is_home_currency: Some(false),
                    ..update("usd")
                }
            ),
            Err(SaveCurrencyError::NoHomeCurrency)
        );
        assert_eq!(homes(&ctx), vec!["usd"]);
    }

    #[actix_rt::test]
    async fn currencies_are_listed_by_code_inactive_ones_too() {
        let ctx = context("central_records_currency_list", MockDataInserts::none()).await;
        insert_currency(&ctx, currency("usd", "USD", 1.0, true)).unwrap();
        insert_currency(&ctx, currency("nzd", "NZD", 1.6, false)).unwrap();
        insert_currency(&ctx, currency("aud", "AUD", 1.5, false)).unwrap();
        update_currency(
            &ctx,
            UpdateCurrency {
                is_active: Some(false),
                ..update("nzd")
            },
        )
        .unwrap();

        let codes: Vec<String> = currencies(&ctx)
            .unwrap()
            .into_iter()
            .map(|currency| currency.code)
            .collect();
        assert_eq!(codes, vec!["AUD", "NZD", "USD"]);
    }
}
