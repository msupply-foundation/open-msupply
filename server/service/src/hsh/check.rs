//! Checking an uploaded tender on Health Supply Hub (spec/procurement/hsh/rules.md, "Checking
//! HSH" and "Statuses HSH moves a tender through"). Open mSupply keeps no copy of HSH's state: a
//! check reads it each time. A check that finds the tender published moves it to Advertised, and
//! fills each invited supplier's date sent from HSH. HSH owns an uploaded tender's closing date, so
//! a check saves it as the tender's response deadline. A check that finds an uploaded tender still
//! a draft on HSH, because publishing it stopped, publishes it, as uploading again would.

use std::collections::HashMap;

use chrono::{DateTime, FixedOffset, NaiveDateTime, SubsecRound, Utc};
use repository::{
    ActivityLogType, EqualFilter, NameRowRepository, RepositoryError, TenderRow,
    TenderRowRepository, TenderStatus, TenderSupplierFilter, TenderSupplierRepository,
    TenderSupplierRow, TenderSupplierRowRepository, TenderWorkflow, TransactionError,
};
use serde::Serialize;

use super::{
    HshClient, HshError,
    settings::{get_hsh_settings, is_central_server_connected_to_hsh},
    suppliers::suppliers_by_hsh_id,
    types::{HshOrganisationRef, HshQuoteSummary, HshTenderRequest, HshTenderRequestStatus},
    upload::{lock_tender_upload, publish_on_hsh},
};
use crate::{
    activity_log::activity_log_entry_with_diff,
    service_provider::{ServiceContext, ServiceProvider},
    tender::{
        common::{TenderLookupError, find_store_tender, find_store_tender_for_update},
        mark_as_sent::date_sent_keeps_rules,
    },
};

#[derive(Debug, PartialEq)]
pub enum CheckTenderOnHshError {
    TenderDoesNotExist,
    /// Only an uploaded tender is on HSH
    NotUploaded,
    DatabaseError(RepositoryError),
}

/// What HSH says about the tender
#[derive(Debug, Clone, PartialEq)]
pub enum HshTenderState {
    /// The central server isn't connected to HSH now, so it wasn't asked
    NotConnected,
    /// HSH couldn't be reached, or refused the check
    Failed(HshError),
    /// HSH has no tender request for the tender
    NotFound,
    Found(HshTenderFound),
}

#[derive(Debug, Clone, PartialEq)]
pub struct HshTenderFound {
    pub status: HshTenderRequestStatus,
    pub published_datetime: Option<DateTime<Utc>>,
    pub closing_datetime: DateTime<Utc>,
    pub quotes_downloadable: bool,
    /// The suppliers on HSH that were invited or quoted there and aren't linked to a supplier in
    /// open mSupply, by name
    pub unlinked_suppliers: Vec<HshOrganisationRef>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct HshTenderCheck {
    /// The tender after the check
    pub tender: TenderRow,
    pub state: HshTenderState,
}

/// The "published on HSH" log entry: the status move, and when HSH published the tender
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct PublishedLog {
    status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    published_on_hsh: Option<DateTime<Utc>>,
}

/// The "closing date changed on HSH" log entry: the response deadline before the check, and the
/// closing date HSH holds, which the check saved
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct ClosingDateLog {
    response_deadline: Option<NaiveDateTime>,
}

/// Checks the uploaded tender on HSH, as the user in the store. `time_zone` is the user's, which
/// a supplier's date sent is counted in. `can_publish` is whether the user may change the tender
/// (the "create and edit tenders" ability): only then does the check publish a tender whose
/// publishing stopped and record what HSH says. Anyone else's check only reads.
pub async fn check_tender_on_hsh(
    service_provider: &ServiceProvider,
    store_id: &str,
    user_id: &str,
    tender_id: &str,
    time_zone: FixedOffset,
    can_publish: bool,
) -> Result<HshTenderCheck, CheckTenderOnHshError> {
    let (tender, settings) = {
        let ctx = service_provider.context(store_id.to_string(), user_id.to_string())?;
        let tender = find_store_tender(&ctx.connection, store_id, tender_id)?;
        if tender.hsh_uploaded_datetime.is_none() {
            return Err(CheckTenderOnHshError::NotUploaded);
        }
        let settings = match get_hsh_settings(&ctx.connection)? {
            Some(settings) if is_central_server_connected_to_hsh(&ctx.connection)? => {
                Some(settings)
            }
            _ => None,
        };
        (tender, settings)
    };
    let Some(settings) = settings else {
        return Ok(HshTenderCheck {
            tender,
            state: HshTenderState::NotConnected,
        });
    };

    let read = async {
        let client = HshClient::new(settings)?;
        let organisation = client.organisation().await?;
        let Some(mut tender_request) = client.tender_request(&organisation.id, tender_id).await?
        else {
            return Ok(None);
        };
        // Uploaded and still a draft: publishing stopped, so finish it, one at a time with uploads
        if can_publish
            && tender_request.status == HshTenderRequestStatus::Draft
            && tender.status == TenderStatus::Confirmed
        {
            let _uploading = lock_tender_upload(tender_id).await;
            tender_request = publish_on_hsh(
                &client,
                tender_id,
                tender.workflow == TenderWorkflow::Governance,
            )
            .await?;
        }
        let summaries = client.quote_summaries(tender_id).await?;
        Ok::<_, HshError>(Some((tender_request, summaries)))
    };
    let state = match read.await {
        Err(error) => HshTenderState::Failed(error),
        Ok(None) => HshTenderState::NotFound,
        Ok(Some((tender_request, summaries))) => {
            let ctx = service_provider.context(store_id.to_string(), user_id.to_string())?;
            if !can_publish {
                return Ok(HshTenderCheck {
                    state: found_state(
                        &tender_request,
                        unlinked_suppliers(&ctx.connection, &summaries)?,
                    ),
                    tender,
                });
            }
            return apply_hsh_check(
                &ctx,
                store_id,
                tender_id,
                &tender_request,
                &summaries,
                &time_zone,
            );
        }
    };
    Ok(HshTenderCheck { tender, state })
}

/// Applies what HSH said about the tender: Advertised once HSH has published it, HSH's closing
/// date as the response deadline, and each invited supplier's date sent from when HSH emailed its
/// invitation
pub fn apply_hsh_check(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
    tender_request: &HshTenderRequest,
    summaries: &[HshQuoteSummary],
    time_zone: &FixedOffset,
) -> Result<HshTenderCheck, CheckTenderOnHshError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender_for_update(connection, store_id, tender_id)?;
            if tender.hsh_uploaded_datetime.is_none() {
                return Err(CheckTenderOnHshError::NotUploaded);
            }
            let repository = TenderRowRepository::new(connection);
            let published = matches!(
                tender_request.status,
                HshTenderRequestStatus::Open | HshTenderRequestStatus::Closed
            );
            let tender = if tender.status == TenderStatus::Confirmed && published {
                let advertised = TenderRow {
                    status: TenderStatus::Advertised,
                    advertised_datetime: Some(
                        tender_request
                            .published_datetime
                            .unwrap_or_else(Utc::now)
                            .naive_utc(),
                    ),
                    ..tender.clone()
                };
                repository.upsert_one(&advertised)?;
                activity_log_entry_with_diff(
                    ctx,
                    ActivityLogType::TenderPublishedOnHsh,
                    Some(advertised.id.clone()),
                    Some(&PublishedLog {
                        status: tender.status.as_ref().to_string(),
                        published_on_hsh: None,
                    }),
                    &PublishedLog {
                        status: advertised.status.as_ref().to_string(),
                        published_on_hsh: tender_request.published_datetime,
                    },
                )?;
                advertised
            } else {
                tender
            };
            let tender = save_closing_date(ctx, &repository, tender, tender_request)?;

            let unlinked_suppliers = fill_dates_sent(connection, &tender, summaries, time_zone)?;

            Ok(HshTenderCheck {
                tender: repository
                    // Any store's read: the tender checked above, read back after the check
                    .find_one_by_id_any_store(&tender.id)?
                    .ok_or(RepositoryError::NotFound)?,
                state: found_state(tender_request, unlinked_suppliers),
            })
        })
        .map_err(|error: TransactionError<CheckTenderOnHshError>| error.to_inner_error())
}

/// Saves HSH's closing date as the tender's response deadline, where they differ, and logs the
/// change with both dates. HSH owns the dates of an uploaded tender: its Extend Closing Date, or
/// a correction there, can move it either way. A finalised tender keeps its deadline. Only whole
/// seconds are compared, so a closing date HSH holds to a finer time than the deadline isn't saved
/// again, and logged, on each check. HSH keeps microseconds; a deadline set on screen is to the
/// minute, and one the upload sent may have held more digits than HSH kept.
fn save_closing_date(
    ctx: &ServiceContext,
    repository: &TenderRowRepository,
    tender: TenderRow,
    tender_request: &HshTenderRequest,
) -> Result<TenderRow, RepositoryError> {
    let closing = tender_request.closing_datetime.naive_utc();
    let unchanged = tender
        .response_deadline_datetime
        .is_some_and(|deadline| deadline.trunc_subsecs(0) == closing.trunc_subsecs(0));
    if unchanged || tender.status == TenderStatus::Finalised {
        return Ok(tender);
    }
    let changed = TenderRow {
        response_deadline_datetime: Some(closing),
        ..tender.clone()
    };
    repository.upsert_one(&changed)?;
    activity_log_entry_with_diff(
        ctx,
        ActivityLogType::TenderClosingDateChangedOnHsh,
        Some(changed.id.clone()),
        Some(&ClosingDateLog {
            response_deadline: tender.response_deadline_datetime,
        }),
        &ClosingDateLog {
            response_deadline: changed.response_deadline_datetime,
        },
    )?;
    Ok(changed)
}

/// What HSH said about the tender request
fn found_state(
    tender_request: &HshTenderRequest,
    unlinked_suppliers: Vec<HshOrganisationRef>,
) -> HshTenderState {
    HshTenderState::Found(HshTenderFound {
        status: tender_request.status,
        published_datetime: tender_request.published_datetime,
        closing_datetime: tender_request.closing_datetime,
        quotes_downloadable: tender_request.quotes_downloadable,
        unlinked_suppliers,
    })
}

/// The HSH organisations on the tender linked to no supplier in open mSupply
fn unlinked_suppliers(
    connection: &repository::StorageConnection,
    summaries: &[HshQuoteSummary],
) -> Result<Vec<HshOrganisationRef>, RepositoryError> {
    let organisation_ids: Vec<String> = summaries
        .iter()
        .map(|summary| summary.organisation_id.clone())
        .collect();
    let linked = suppliers_by_hsh_id(connection, &organisation_ids)?;
    Ok(summaries
        .iter()
        .filter(|summary| !linked.contains_key(&summary.organisation_id))
        .map(|summary| {
            summary
                .organisation
                .clone()
                .unwrap_or_else(|| HshOrganisationRef {
                    id: summary.organisation_id.clone(),
                    code: String::new(),
                    name: summary.organisation_id.clone(),
                })
        })
        .collect())
}

/// Gives each invited supplier HSH's date sent, where that keeps its response details valid, and
/// returns the HSH organisations on the tender linked to no supplier
fn fill_dates_sent(
    connection: &repository::StorageConnection,
    tender: &TenderRow,
    summaries: &[HshQuoteSummary],
    time_zone: &FixedOffset,
) -> Result<Vec<HshOrganisationRef>, RepositoryError> {
    let unlinked_suppliers = unlinked_suppliers(connection, summaries)?;

    let sent_by_organisation: HashMap<&str, DateTime<Utc>> = summaries
        .iter()
        .filter_map(|summary| {
            summary
                .email_sent_at
                .map(|sent| (summary.organisation_id.as_str(), sent))
        })
        .collect();
    let suppliers = TenderSupplierRepository::new(connection).query_by_filter(
        TenderSupplierFilter::new().tender_id(EqualFilter::equal_to(tender.id.clone())),
    )?;
    let names = NameRowRepository::new(connection);
    let rows = TenderSupplierRowRepository::new(connection);
    for supplier in suppliers {
        let Some(hsh_id) = names
            .find_one_by_id(&supplier.supplier_name_id)?
            .and_then(|name| name.hsh_id)
        else {
            continue;
        };
        let Some(sent) = sent_by_organisation.get(hsh_id.as_str()) else {
            continue;
        };
        let date_sent = sent.with_timezone(time_zone).date_naive();
        if supplier.date_sent != Some(date_sent) && date_sent_keeps_rules(&supplier, date_sent) {
            rows.upsert_one(&TenderSupplierRow {
                date_sent: Some(date_sent),
                ..supplier
            })?;
        }
    }
    Ok(unlinked_suppliers)
}

impl From<RepositoryError> for CheckTenderOnHshError {
    fn from(error: RepositoryError) -> Self {
        CheckTenderOnHshError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for CheckTenderOnHshError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => CheckTenderOnHshError::TenderDoesNotExist,
            TenderLookupError::DatabaseError(error) => CheckTenderOnHshError::DatabaseError(error),
        }
    }
}
