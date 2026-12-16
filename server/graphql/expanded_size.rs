//! Refuses a GraphQL request that would be too big with its fragments written out in place
//! (#2839), before async-graphql's own checks run.
//!
//! A fragment can spread another fragment twice, which spreads the next twice, and so on: a
//! small document can stand for billions of fields. async-graphql's recursion-depth and
//! complexity checks write every spread out as they walk, so their work doubles with each level,
//! and they run before any sign-in check. This walk measures each fragment once, so it costs no
//! more than the document's length, and it stops as soon as the limit is passed. Both of
//! async-graphql's walks do work in proportion to the written-out size, so capping that size
//! caps them too.
//!
//! It runs while the request is prepared: it parses the query itself with
//! `Request::parsed_query`, which keeps the parsed document for async-graphql to use, so the query
//! is still parsed only once.

use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
};

use async_graphql::{
    Name, Positioned, Request, ServerError, ServerResult,
    extensions::{Extension, ExtensionContext, ExtensionFactory, NextPrepareRequest},
    parser::types::{ExecutableDocument, FragmentDefinition, SelectionSet},
};

pub const QUERY_TOO_LARGE: &str = "Query is too large once its fragments are written out";

/// Deeper than async-graphql allows anyway (its recursion depth limit is 32), so refusing here
/// never refuses a query that would otherwise run. It keeps a long chain of fragments, each
/// spreading the next, from using up the stack.
const MAX_DEPTH: usize = 64;

/// Refuses a request whose selections, with every fragment written out in place, number more
/// than the given limit.
pub struct ExpandedSizeLimit(pub usize);

impl ExtensionFactory for ExpandedSizeLimit {
    fn create(&self) -> Arc<dyn Extension> {
        Arc::new(ExpandedSizeExtension { limit: self.0 })
    }
}

struct ExpandedSizeExtension {
    limit: usize,
}

#[async_trait::async_trait]
impl Extension for ExpandedSizeExtension {
    async fn prepare_request(
        &self,
        ctx: &ExtensionContext<'_>,
        request: Request,
        next: NextPrepareRequest<'_>,
    ) -> ServerResult<Request> {
        let mut request = next.run(ctx, request).await?;
        let document = request.parsed_query()?;
        if expanded_size(document, self.limit).is_none() {
            log::warn!("Refused a GraphQL request too large once its fragments are written out");
            return Err(ServerError::new(QUERY_TOO_LARGE, None));
        }
        Ok(request)
    }
}

/// How many selections the document holds with every fragment written out in place, summed over
/// all its operations. `None` once that passes `limit`, or the document nests deeper than
/// [`MAX_DEPTH`].
///
/// Every field (`__typename` included), inline fragment and fragment spread counts as one.
pub(crate) fn expanded_size(document: &ExecutableDocument, limit: usize) -> Option<usize> {
    expanded_size_with_fragments(
        document
            .operations
            .iter()
            .map(|(_, operation)| &operation.node.selection_set.node),
        &document.fragments,
        limit,
    )
}

/// [`expanded_size`] for the given selection sets, with fragments looked up in `fragments`
pub(crate) fn expanded_size_with_fragments<'a>(
    selection_sets: impl IntoIterator<Item = &'a SelectionSet>,
    fragments: &'a HashMap<Name, Positioned<FragmentDefinition>>,
    limit: usize,
) -> Option<usize> {
    let mut measure = Measure {
        fragments,
        limit,
        sizes: HashMap::new(),
        measuring: HashSet::new(),
    };
    let mut total = 0usize;
    for selection_set in selection_sets {
        let size = measure.selection_set(selection_set, 0)?;
        total = measure.add(total, size)?;
    }
    Some(total)
}

struct Measure<'a> {
    fragments: &'a HashMap<Name, Positioned<FragmentDefinition>>,
    limit: usize,
    /// Each fragment's size once measured, so it's measured once however often it's spread
    sizes: HashMap<&'a str, usize>,
    /// Fragments being measured, so a cycle (refused later, by validation) can't loop here
    measuring: HashSet<&'a str>,
}

impl<'a> Measure<'a> {
    /// `total + size`, or `None` once that passes the limit
    fn add(&self, total: usize, size: usize) -> Option<usize> {
        let total = total.saturating_add(size);
        (total <= self.limit).then_some(total)
    }

    fn selection_set(&mut self, selection_set: &'a SelectionSet, depth: usize) -> Option<usize> {
        if depth > MAX_DEPTH {
            return None;
        }
        let mut total = 0;
        for selection in &selection_set.items {
            use async_graphql::parser::types::Selection;
            let inner = match &selection.node {
                Selection::Field(field) => {
                    self.selection_set(&field.node.selection_set.node, depth + 1)?
                }
                Selection::InlineFragment(fragment) => {
                    self.selection_set(&fragment.node.selection_set.node, depth + 1)?
                }
                Selection::FragmentSpread(spread) => {
                    self.fragment(spread.node.fragment_name.node.as_str(), depth + 1)?
                }
            };
            total = self.add(total, self.add(1, inner)?)?;
        }
        Some(total)
    }

    fn fragment(&mut self, name: &'a str, depth: usize) -> Option<usize> {
        if let Some(size) = self.sizes.get(name) {
            return Some(*size);
        }
        let Some(fragment) = self.fragments.get(name) else {
            // Unknown fragment: refused later, by validation
            return Some(0);
        };
        if !self.measuring.insert(name) {
            return Some(0);
        }
        let size = self.selection_set(&fragment.node.selection_set.node, depth)?;
        self.measuring.remove(name);
        self.sizes.insert(name, size);
        Some(size)
    }
}

#[cfg(test)]
mod tests {
    use std::{
        sync::mpsc,
        thread,
        time::{Duration, Instant},
    };

    use async_graphql::{EmptyMutation, EmptySubscription, Object, Schema, parser::parse_query};

    use super::*;

    const LIMIT: usize = 100;

    struct Query;

    #[Object]
    impl Query {
        async fn value(&self) -> i32 {
            1
        }

        async fn nested(&self) -> Query {
            Query
        }
    }

    fn schema() -> Schema<Query, EmptyMutation, EmptySubscription> {
        Schema::build(Query, EmptyMutation, EmptySubscription)
            .extension(ExpandedSizeLimit(LIMIT))
            .finish()
    }

    fn size(query: &str) -> Option<usize> {
        expanded_size(&parse_query(query).unwrap(), LIMIT)
    }

    /// `levels` fragments, each spreading the next twice: 2^levels fields written out
    fn doubling_fragments(levels: usize) -> String {
        let mut document = String::from("query { ...F1 }\n");
        for level in 1..levels {
            let next = level + 1;
            document.push_str(&format!(
                "fragment F{level} on Query {{ a: nested {{ ...F{next} }} b: nested {{ ...F{next} }} }}\n"
            ));
        }
        document.push_str(&format!("fragment F{levels} on Query {{ value }}"));
        document
    }

    /// A chain of `length` fragments, each spreading the next once
    fn fragment_chain(length: usize) -> String {
        let mut document = String::from("query { ...F1 }\n");
        for link in 1..length {
            document.push_str(&format!(
                "fragment F{link} on Query {{ ...F{} }}\n",
                link + 1
            ));
        }
        document.push_str(&format!("fragment F{length} on Query {{ value }}"));
        document
    }

    #[test]
    fn every_selection_counts_one() {
        assert_eq!(size("{ value }"), Some(1));
        assert_eq!(size("{ __typename value }"), Some(2));
        // nested + value
        assert_eq!(size("{ nested { value } }"), Some(2));
        // inline fragment + value
        assert_eq!(size("{ ... on Query { value } }"), Some(2));
        // spread + value, twice
        assert_eq!(size("{ ...F ...F } fragment F on Query { value }"), Some(4));
    }

    #[test]
    fn every_operation_counts() {
        assert_eq!(
            size("query A { value } query B { value nested { value } }"),
            Some(4)
        );
    }

    #[test]
    fn the_limit_is_inclusive() {
        let at_limit = format!("{{ {} }}", "value ".repeat(LIMIT));
        assert_eq!(size(&at_limit), Some(LIMIT));
        let over = format!("{{ {} }}", "value ".repeat(LIMIT + 1));
        assert_eq!(size(&over), None);
    }

    /// `levels` fragments, each spreading the next `width` times
    fn wide_fragments(levels: usize, width: usize) -> String {
        let mut document = String::from("query { ...F1 }\n");
        for level in 1..levels {
            let spreads = format!("...F{} ", level + 1).repeat(width);
            document.push_str(&format!("fragment F{level} on Query {{ {spreads} }}\n"));
        }
        document.push_str(&format!("fragment F{levels} on Query {{ value }}"));
        document
    }

    /// Measures on a thread with a time limit, so measuring every spread fails instead of hanging
    fn measure_quickly(document: String, limit: usize) -> Option<usize> {
        let document = parse_query(document).unwrap();
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || sender.send(expanded_size(&document, limit)).unwrap());
        receiver
            .recv_timeout(Duration::from_secs(10))
            .expect("measuring took too long: fragments aren't measured once each")
    }

    #[test]
    fn doubling_fragments_are_measured_once_each() {
        // 2^30 fields written out, measured without writing them out
        let size = measure_quickly(doubling_fragments(30), usize::MAX).unwrap();
        assert!(size > 1 << 30, "{size}");
        assert_eq!(measure_quickly(doubling_fragments(30), LIMIT), None);
    }

    #[test]
    fn the_count_saturates_rather_than_wrapping() {
        // 100^12 selections, past usize::MAX: stays at the maximum rather than wrapping round to
        // a small number that would pass the limit
        assert_eq!(
            measure_quickly(wide_fragments(12, 100), usize::MAX),
            Some(usize::MAX)
        );
    }

    #[test]
    fn a_long_fragment_chain_is_refused_not_overflowed() {
        assert!(size(&fragment_chain(30)).is_some());
        assert_eq!(size(&fragment_chain(10_000)), None);
    }

    #[test]
    fn unknown_fragments_and_cycles_are_left_to_validation() {
        assert_eq!(size("{ ...Missing value }"), Some(2));
        assert_eq!(
            size("{ ...A } fragment A on Query { ...B } fragment B on Query { ...A value }"),
            // spread A, spread B, spread A (cycle, 0), value
            Some(4)
        );
    }

    #[actix_rt::test]
    async fn a_large_request_is_refused_quickly() {
        let start = Instant::now();
        let response = schema().execute(doubling_fragments(30)).await;
        assert!(
            start.elapsed() < Duration::from_secs(1),
            "{:?}",
            start.elapsed()
        );
        assert!(response.data == async_graphql::Value::Null, "{response:?}");
        assert_eq!(response.errors.len(), 1, "{response:?}");
        assert_eq!(response.errors[0].message, QUERY_TOO_LARGE);
    }

    #[actix_rt::test]
    async fn a_small_request_runs() {
        let response = schema()
            .execute("{ ...F ...F } fragment F on Query { nested { value } }")
            .await;
        assert!(response.errors.is_empty(), "{response:?}");
        assert_eq!(
            response.data.to_string(),
            r#"{nested: {value: 1}}"#,
            "{response:?}"
        );
    }

    #[actix_rt::test]
    async fn a_parse_error_is_still_reported() {
        let response = schema().execute("{ value").await;
        assert_eq!(response.errors.len(), 1, "{response:?}");
        assert_ne!(response.errors[0].message, QUERY_TOO_LARGE);
    }
}
