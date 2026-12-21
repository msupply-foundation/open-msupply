use crate::{
    EqualFilter, ItemRow, ItemType, MasterListRepository, Pagination, Sort, StringFilter,
    diesel_macros::{
        apply_equal_filter, apply_sort_no_case, apply_string_filter, apply_string_or_filter,
    },
    item_store_join::item_store_join,
    repository_error::RepositoryError,
};

use super::{
    DBType, MasterListFilter, MasterListLineRow, StorageConnection, item_row::item,
    master_list_line_row::master_list_line, master_list_row::master_list,
};

use diesel::{dsl::not, helper_types::IntoBoxed, prelude::*};

#[derive(Clone, Debug, PartialEq)]
pub struct MasterListLine {
    pub id: String,
    pub item_id: String,
    pub master_list_id: String,
    pub price_per_unit: Option<f64>,
}

type MasterListLineJoin = (MasterListLineRow, ItemRow);

/// A line with what a list of a master list's items shows of its item. Reads no other item
/// column, so not the item's legacy record.
#[derive(Clone, Debug, PartialEq)]
pub struct MasterListLineWithItem {
    pub line: MasterListLineRow,
    pub item_code: String,
    pub item_name: String,
    pub item_unit_id: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Default)]
pub struct MasterListLineFilter {
    pub id: Option<EqualFilter<String>>,
    pub item_id: Option<EqualFilter<String>>,
    pub master_list_id: Option<EqualFilter<String>>,
    pub item_type: Option<EqualFilter<ItemType>>,
    pub master_list: Option<MasterListFilter>,
    pub ignore_for_orders: Option<bool>,
    /// The master list's name or the item's code.
    pub master_list_name_or_item_code: Option<StringFilter>,
}

pub enum MasterListLineSortField {
    Name,
    Code,
}

pub type MasterListLineSort = Sort<MasterListLineSortField>;

pub struct MasterListLineRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> MasterListLineRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        MasterListLineRepository { connection }
    }

    pub fn count(&self, filter: Option<MasterListLineFilter>) -> Result<i64, RepositoryError> {
        // TODO (beyond M1), check that store_id matches current store
        let query = Self::create_filtered_query(filter, None)?;

        Ok(query
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    pub fn query_by_filter(
        &self,
        filter: MasterListLineFilter,
        store_id: Option<String>,
    ) -> Result<Vec<MasterListLine>, RepositoryError> {
        // TODO (beyond M1), check that store_id matches current store
        let mut query = Self::create_filtered_query(Some(filter), store_id)?;

        query = query.order(master_list_line::id.asc());

        let result = query.load::<MasterListLineJoin>(self.connection.lock().connection())?;

        Ok(result.into_iter().map(to_domain).collect())
    }

    /// Each line with its item's code and name, in no set order. Reads no other item column, so
    /// not the item's legacy record.
    pub fn query_with_item_code_and_name(
        &self,
        filter: MasterListLineFilter,
    ) -> Result<Vec<(MasterListLineRow, String, String)>, RepositoryError> {
        Ok(Self::create_filtered_query(Some(filter), None)?
            .select((master_list_line::all_columns, item::code, item::name))
            .load(self.connection.lock().connection())?)
    }

    /// A master list's lines with their items, those whose item code or name matches
    /// `item_code_or_name` if given, by item name unless `sort` says otherwise.
    pub fn query_with_items(
        &self,
        master_list_id: &str,
        item_code_or_name: Option<StringFilter>,
        pagination: Pagination,
        sort: Option<MasterListLineSort>,
    ) -> Result<Vec<MasterListLineWithItem>, RepositoryError> {
        let mut query = Self::with_items_query(master_list_id, item_code_or_name);
        let sort = sort.unwrap_or(MasterListLineSort {
            key: MasterListLineSortField::Name,
            desc: None,
        });
        match sort.key {
            MasterListLineSortField::Name => {
                apply_sort_no_case!(query, sort, item::name);
            }
            MasterListLineSortField::Code => {
                apply_sort_no_case!(query, sort, item::code);
            }
        }
        Ok(query
            // Stable tiebreaker so pages don't shuffle or drop rows when names tie.
            .then_order_by(master_list_line::id.asc())
            .offset(pagination.offset as i64)
            .limit(pagination.limit as i64)
            .select((
                master_list_line::all_columns,
                item::code,
                item::name,
                item::unit_id,
            ))
            .load::<(MasterListLineRow, String, String, Option<String>)>(
                self.connection.lock().connection(),
            )?
            .into_iter()
            .map(
                |(line, item_code, item_name, item_unit_id)| MasterListLineWithItem {
                    line,
                    item_code,
                    item_name,
                    item_unit_id,
                },
            )
            .collect())
    }

    /// How many lines `query_with_items` finds over all its pages.
    pub fn count_with_items(
        &self,
        master_list_id: &str,
        item_code_or_name: Option<StringFilter>,
    ) -> Result<i64, RepositoryError> {
        Ok(Self::with_items_query(master_list_id, item_code_or_name)
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    fn with_items_query(
        master_list_id: &str,
        item_code_or_name: Option<StringFilter>,
    ) -> BoxedMasterListLineQuery {
        let mut query = query().into_boxed();
        // Before the master list, so the `or` holds only the code and the name.
        if item_code_or_name.is_some() {
            apply_string_filter!(query, item_code_or_name.clone(), item::code);
            apply_string_or_filter!(query, item_code_or_name, item::name);
        }
        query.filter(master_list_line::master_list_id.eq(master_list_id.to_string()))
    }

    /// How many lines each master list with any has, by master list id.
    pub fn count_by_master_list(&self) -> Result<Vec<(String, i64)>, RepositoryError> {
        Ok(master_list_line::table
            .group_by(master_list_line::master_list_id)
            .select((master_list_line::master_list_id, diesel::dsl::count_star()))
            .load(self.connection.lock().connection())?)
    }

    pub fn query(
        &self,
        pagination: Pagination,
        filter: Option<MasterListLineFilter>,
        sort: Option<MasterListLineSort>,
        store_id: Option<String>,
    ) -> Result<Vec<MasterListLine>, RepositoryError> {
        // TODO (beyond M1), check that store_id matches current store
        let mut query = Self::create_filtered_query(filter, store_id)?;

        if let Some(sort) = sort {
            match sort.key {
                MasterListLineSortField::Name => {
                    apply_sort_no_case!(query, sort, item::name);
                }
                MasterListLineSortField::Code => {
                    apply_sort_no_case!(query, sort, item::code);
                }
            }
        } else {
            query = query.order(master_list_line::id.asc())
        }

        let result = query
            // Stable tiebreaker so paginated results don't shuffle or drop rows
            // when the primary sort column has ties.
            .then_order_by(master_list_line::id.asc())
            .offset(pagination.offset as i64)
            .limit(pagination.limit as i64)
            .load::<MasterListLineJoin>(self.connection.lock().connection())?;

        Ok(result.into_iter().map(to_domain).collect())
    }

    pub fn create_filtered_query(
        filter: Option<MasterListLineFilter>,
        store_id: Option<String>,
    ) -> Result<BoxedMasterListLineQuery, RepositoryError> {
        let mut query = query().into_boxed();

        if let Some(f) = filter {
            if let Some(text) = f.master_list_name_or_item_code {
                let mut master_lists = master_list::table.into_boxed::<DBType>();
                apply_string_filter!(master_lists, Some(text.clone()), master_list::name);
                let mut items = item::table.into_boxed::<DBType>();
                apply_string_filter!(items, Some(text), item::code);
                query = query.filter(
                    master_list_line::master_list_id
                        .eq_any(master_lists.select(master_list::id))
                        .or(master_list_line::item_id.eq_any(items.select(item::id))),
                );
            }
            apply_equal_filter!(query, f.id, master_list_line::id);
            apply_equal_filter!(query, f.item_id, item::id);
            apply_equal_filter!(query, f.master_list_id, master_list_line::master_list_id);
            apply_equal_filter!(query, f.item_type, item::type_);

            if f.master_list.is_some() {
                let master_list_ids = MasterListRepository::create_filtered_query(f.master_list)
                    .select(master_list::id);

                query = query.filter(master_list_line::master_list_id.eq_any(master_list_ids));
            }

            // `false` excludes the barred items; an item with no join row is orderable.
            if let Some(ignore_for_orders) = f.ignore_for_orders {
                let mut ignored_item_ids = item_store_join::table
                    .select(item_store_join::item_id)
                    .filter(item_store_join::ignore_for_orders.eq(true))
                    .into_boxed();

                if let Some(store_id) = store_id {
                    ignored_item_ids =
                        ignored_item_ids.filter(item_store_join::store_id.eq(store_id));
                }

                query = if ignore_for_orders {
                    query.filter(master_list_line::item_id.eq_any(ignored_item_ids))
                } else {
                    query.filter(not(master_list_line::item_id.eq_any(ignored_item_ids)))
                };
            }
        }

        Ok(query)
    }
}

#[diesel::dsl::auto_type]
fn query() -> _ {
    master_list_line::table.inner_join(item::table)
}

type BoxedMasterListLineQuery = IntoBoxed<'static, query, DBType>;

fn to_domain((master_list_line_row, item_row): MasterListLineJoin) -> MasterListLine {
    MasterListLine {
        id: master_list_line_row.id,
        master_list_id: master_list_line_row.master_list_id,
        item_id: item_row.id,
        price_per_unit: master_list_line_row.price_per_unit,
    }
}

impl MasterListLineFilter {
    pub fn new() -> MasterListLineFilter {
        Self::default()
    }

    pub fn id(mut self, filter: EqualFilter<String>) -> Self {
        self.id = Some(filter);
        self
    }

    pub fn item_id(mut self, filter: EqualFilter<String>) -> Self {
        self.item_id = Some(filter);
        self
    }

    pub fn master_list_id(mut self, filter: EqualFilter<String>) -> Self {
        self.master_list_id = Some(filter);
        self
    }

    pub fn item_type(mut self, filter: EqualFilter<ItemType>) -> Self {
        self.item_type = Some(filter);
        self
    }

    pub fn master_list(mut self, filter: MasterListFilter) -> Self {
        self.master_list = Some(filter);
        self
    }

    pub fn ignore_for_orders(mut self, ignore_for_orders: bool) -> Self {
        self.ignore_for_orders = Some(ignore_for_orders);
        self
    }
}

#[cfg(test)]
mod tests {
    use crate::{
        EqualFilter, ItemStoreJoinRow, ItemStoreJoinRowRepository, ItemStoreJoinRowRepositoryTrait,
        MasterListLineFilter, MasterListLineRepository, Pagination,
        mock::{
            MockDataInserts, mock_item_a, mock_item_b,
            mock_master_list_master_list_line_filter_test, mock_store_a,
        },
        test_db,
    };

    // An item is barred only where its store join says so: `true` returns the
    // barred lines, `false` every other — a join saying "not barred" and no
    // join at all alike.
    #[actix_rt::test]
    async fn test_master_list_line_query_filter_ignore_for_orders() {
        let (_, storage_connection, _, _) = test_db::setup_all(
            "test_master_list_line_query_filter_ignore_for_orders",
            MockDataInserts::none()
                .units()
                .items()
                .names()
                .stores()
                .full_master_lists(),
        )
        .await;
        ItemStoreJoinRowRepository::new(&storage_connection)
            .upsert_one(&ItemStoreJoinRow {
                id: "join_a".to_string(),
                store_id: mock_store_a().id,
                item_id: mock_item_a().id,
                ignore_for_orders: true,
                ..Default::default()
            })
            .unwrap();

        let repository = MasterListLineRepository::new(&storage_connection);
        let item_ids = |ignore_for_orders: bool| -> Vec<String> {
            repository
                .query(
                    Pagination::new(),
                    Some(MasterListLineFilter {
                        master_list_id: Some(EqualFilter::equal_to(
                            mock_master_list_master_list_line_filter_test()
                                .master_list
                                .id,
                        )),
                        ignore_for_orders: Some(ignore_for_orders),
                        ..Default::default()
                    }),
                    None,
                    Some(mock_store_a().id),
                )
                .unwrap()
                .into_iter()
                .map(|line| line.item_id)
                .collect()
        };

        assert_eq!(item_ids(true), vec![mock_item_a().id]);
        assert_eq!(item_ids(false), vec![mock_item_b().id]);
    }
}
