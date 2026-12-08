use chrono::FixedOffset;
use repository::{
    EqualFilter, PaginationOption, RepositoryError, Tender, TenderFilter, TenderRepository,
    TenderSort,
};

use super::attention::{TenderAttention, tender_attention, today_in_time_zone};
use crate::{
    ListError, ListResult, get_pagination_or_default, i64_to_u32, service_provider::ServiceContext,
};

/// The tender list's filters. The store is always the caller's.
#[derive(Clone, Default)]
pub struct TenderListFilter {
    pub tender: TenderFilter,
    /// Worked out in Rust from each tender's term, then applied as an id filter.
    pub attention: Option<TenderAttention>,
}

impl TenderListFilter {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn tender(mut self, filter: TenderFilter) -> Self {
        self.tender = filter;
        self
    }

    pub fn attention(mut self, attention: TenderAttention) -> Self {
        self.attention = Some(attention);
        self
    }
}

pub fn get_tenders(
    ctx: &ServiceContext,
    store_id: &str,
    pagination: Option<PaginationOption>,
    filter: Option<TenderListFilter>,
    sort: Option<TenderSort>,
    time_zone: &FixedOffset,
) -> Result<ListResult<Tender>, ListError> {
    let pagination = get_pagination_or_default(pagination)?;
    let repository = TenderRepository::new(&ctx.connection);

    let TenderListFilter {
        tender: mut filter,
        attention,
    } = filter.unwrap_or_default();
    filter.store_id = Some(EqualFilter::equal_to(store_id.to_string()));

    if let Some(attention) = attention {
        let today = today_in_time_zone(time_zone);
        let ids = repository
            .query_by_filter(filter.clone())?
            .into_iter()
            .filter(|tender| tender_attention(tender, today, time_zone) == Some(attention))
            .map(|tender| tender.id)
            .collect();
        filter.id = Some(EqualFilter::equal_any(ids));
    }

    Ok(ListResult {
        rows: repository.query(pagination, Some(filter.clone()), sort)?,
        count: i64_to_u32(repository.count(Some(filter))?),
    })
}

pub fn get_tender(
    ctx: &ServiceContext,
    store_id: &str,
    id: &str,
) -> Result<Option<Tender>, RepositoryError> {
    TenderRepository::new(&ctx.connection).query_one(
        TenderFilter::new()
            .id(EqualFilter::equal_to(id.to_string()))
            .store_id(EqualFilter::equal_to(store_id.to_string())),
    )
}

#[cfg(test)]
mod test {
    use chrono::{Duration, FixedOffset, NaiveDate, Utc};
    use repository::{
        DatetimeFilter, EqualFilter, Sort, StringFilter, TenderFilter, TenderRow,
        TenderRowRepository, TenderSortField, TenderStatus, TenderTerm,
        mock::{MockDataInserts, mock_store_a, mock_store_b, mock_user_account_a},
        test_db::setup_all,
    };

    use crate::{
        service_provider::ServiceProvider,
        tender::{TenderAttention, TenderListFilter, test_util::tender_row},
    };

    fn utc() -> FixedOffset {
        FixedOffset::east_opt(0).unwrap()
    }

    fn datetime(year: i32, month: u32, day: u32) -> chrono::NaiveDateTime {
        NaiveDate::from_ymd_opt(year, month, day)
            .unwrap()
            .and_hms_opt(12, 0, 0)
            .unwrap()
    }

    #[actix_rt::test]
    async fn list_holds_the_store_tenders_and_filters_and_sorts_them() {
        let (_, connection, connection_manager, _) =
            setup_all("tender_list_filters_and_sorts", MockDataInserts::all()).await;
        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.tender_service;
        let repo = TenderRowRepository::new(&connection);

        let planning = TenderRow {
            description: Some("Antimalarials".to_string()),
            reference: Some("REF-A".to_string()),
            created_datetime: datetime(2026, 1, 10),
            response_deadline_datetime: Some(datetime(2026, 9, 1)),
            ..tender_row("planning", 1, TenderStatus::Planning)
        };
        let advertised = TenderRow {
            description: Some("bandages".to_string()),
            reference: Some("ZZ-MALARIA".to_string()),
            created_datetime: datetime(2026, 2, 10),
            response_deadline_datetime: Some(datetime(2026, 7, 1)),
            advertised_datetime: Some(datetime(2026, 3, 5)),
            ..tender_row("advertised", 2, TenderStatus::Advertised)
        };
        let finalised = TenderRow {
            description: Some("Cotton".to_string()),
            created_datetime: datetime(2026, 3, 10),
            advertised_datetime: Some(datetime(2026, 4, 5)),
            ..tender_row("finalised", 3, TenderStatus::Finalised)
        };
        let confirmed = TenderRow {
            description: Some("Dressings".to_string()),
            created_datetime: datetime(2026, 4, 10),
            ..tender_row("confirmed", 4, TenderStatus::Confirmed)
        };
        let other_store = TenderRow {
            store_id: mock_store_b().id,
            ..tender_row("other_store", 5, TenderStatus::Planning)
        };
        for tender in [&planning, &advertised, &finalised, &confirmed, &other_store] {
            repo.upsert_one(tender).unwrap();
        }

        let ids = |filter: Option<TenderListFilter>, sort: Option<Sort<TenderSortField>>| {
            service
                .get_tenders(&context, &mock_store_a().id, None, filter, sort, &utc())
                .unwrap()
                .rows
                .into_iter()
                .map(|tender| tender.id)
                .collect::<Vec<String>>()
        };
        let filtered =
            |filter: TenderFilter| ids(Some(TenderListFilter::new().tender(filter)), None);
        let sorted = |key, desc| {
            ids(
                None,
                Some(Sort {
                    key,
                    desc: Some(desc),
                }),
            )
        };

        // covers: OMS-REG-PRCM-OVW-01.1
        // covers: OMS-REG-PRCM-OVW-01.2
        // covers: OMS-REG-PRCM-OVW-01.11
        assert_eq!(
            ids(None, None),
            vec!["confirmed", "finalised", "advertised", "planning"]
        );

        // covers: OMS-REG-PRCM-OVW-01.4
        assert_eq!(
            filtered(TenderFilter::new().description_or_reference(StringFilter::like("antimal"))),
            vec!["planning"]
        );
        // covers: OMS-REG-PRCM-OVW-01.5
        assert_eq!(
            filtered(TenderFilter::new().description_or_reference(StringFilter::like("zz-mal"))),
            vec!["advertised"]
        );
        // Text in either column matches.
        assert_eq!(
            filtered(TenderFilter::new().description_or_reference(StringFilter::like("malaria"))),
            vec!["advertised", "planning"]
        );

        // covers: OMS-REG-PRCM-OVW-01.6
        assert_eq!(
            filtered(TenderFilter::new().status(EqualFilter::equal_any(vec![
                TenderStatus::Planning,
                TenderStatus::Finalised,
            ]))),
            vec!["finalised", "planning"]
        );

        // covers: OMS-REG-PRCM-OVW-01.7
        assert_eq!(
            filtered(
                TenderFilter::new().created_datetime(DatetimeFilter::date_range(
                    datetime(2026, 2, 1),
                    datetime(2026, 3, 31),
                ))
            ),
            vec!["finalised", "advertised"]
        );

        // covers: OMS-REG-PRCM-OVW-01.19
        assert_eq!(
            filtered(
                TenderFilter::new().advertised_datetime(DatetimeFilter::date_range(
                    datetime(2026, 3, 1),
                    datetime(2026, 3, 31),
                ))
            ),
            vec!["advertised"]
        );
        assert_eq!(
            filtered(
                TenderFilter::new()
                    .advertised_datetime(DatetimeFilter::after_or_equal_to(datetime(2020, 1, 1),))
            ),
            vec!["finalised", "advertised"]
        );

        // covers: OMS-REG-PRCM-OVW-01.10
        assert_eq!(
            filtered(
                TenderFilter::new()
                    .description_or_reference(StringFilter::like("a"))
                    .status(EqualFilter::equal_any(vec![
                        TenderStatus::Planning,
                        TenderStatus::Advertised,
                    ]))
                    .created_datetime(DatetimeFilter::after_or_equal_to(datetime(2026, 2, 1)))
            ),
            vec!["advertised"]
        );

        // covers: OMS-REG-PRCM-OVW-01.12
        assert_eq!(
            sorted(TenderSortField::Status, false),
            vec!["planning", "confirmed", "advertised", "finalised"]
        );
        // covers: OMS-REG-PRCM-OVW-01.13
        assert_eq!(
            sorted(TenderSortField::Description, false),
            vec!["planning", "advertised", "finalised", "confirmed"]
        );
        // covers: OMS-REG-PRCM-OVW-01.14
        assert_eq!(
            sorted(TenderSortField::CreatedDatetime, true),
            vec!["confirmed", "finalised", "advertised", "planning"]
        );
        // covers: OMS-REG-PRCM-OVW-01.15
        assert_eq!(
            sorted(TenderSortField::ResponseDeadlineDatetime, false)[2..],
            ["advertised", "planning"]
        );
        assert_eq!(
            sorted(TenderSortField::Number, false),
            vec!["planning", "advertised", "finalised", "confirmed"]
        );

        // One tender by id, only in its own store.
        // covers: OMS-REG-PRCM-08.8
        assert_eq!(
            service
                .get_tender(&context, &mock_store_a().id, "finalised")
                .unwrap()
                .map(|tender| tender.status),
            Some(TenderStatus::Finalised)
        );
        assert_eq!(
            service
                .get_tender(&context, &mock_store_a().id, "other_store")
                .unwrap(),
            None
        );
    }

    #[actix_rt::test]
    async fn attention_filters() {
        let (_, connection, connection_manager, _) =
            setup_all("tender_list_attention_filters", MockDataInserts::all()).await;
        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.tender_service;
        let repo = TenderRowRepository::new(&connection);

        let today = Utc::now().naive_utc().date();
        let ending = |id: &str, number, status, end: NaiveDate| TenderRow {
            term: Some(TenderTerm::ContractEndDate),
            contract_end_date: Some(end),
            confirmed_datetime: Some(datetime(2025, 1, 1)),
            ..tender_row(id, number, status)
        };
        let approaching = ending(
            "approaching",
            1,
            TenderStatus::Advertised,
            today + Duration::days(30),
        );
        let due = ending(
            "due",
            2,
            TenderStatus::Confirmed,
            today - Duration::days(30),
        );
        let neither = ending(
            "neither",
            3,
            TenderStatus::Confirmed,
            today + Duration::days(400),
        );
        let planning_past_end = ending(
            "planning_past_end",
            4,
            TenderStatus::Planning,
            today - Duration::days(30),
        );
        for tender in [&approaching, &due, &neither, &planning_past_end] {
            repo.upsert_one(tender).unwrap();
        }

        let ids = |attention| {
            service
                .get_tenders(
                    &context,
                    &mock_store_a().id,
                    None,
                    Some(TenderListFilter::new().attention(attention)),
                    None,
                    &utc(),
                )
                .unwrap()
                .rows
                .into_iter()
                .map(|tender| tender.id)
                .collect::<Vec<String>>()
        };

        // covers: OMS-REG-PRCM-OVW-01.8
        assert_eq!(ids(TenderAttention::ApproachingExpiry), vec!["approaching"]);
        // covers: OMS-REG-PRCM-OVW-01.9
        assert_eq!(ids(TenderAttention::DueForFinalising), vec!["due"]);

        // Combined with another filter.
        let result = service
            .get_tenders(
                &context,
                &mock_store_a().id,
                None,
                Some(
                    TenderListFilter::new()
                        .tender(TenderFilter::new().status(TenderStatus::Advertised.equal_to()))
                        .attention(TenderAttention::DueForFinalising),
                ),
                None,
                &utc(),
            )
            .unwrap();
        assert_eq!(result.count, 0);
    }
}
