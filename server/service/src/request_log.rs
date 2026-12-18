//! Who made the HTTP request being served, for its line in the request log.
//!
//! The server opens a [`scope`] around each request. Code that identifies the caller (sync site
//! authentication, user session checks) calls [`record_site`] or [`record_user`], and the
//! request's log line reads the result when the request finishes. Only ids are recorded, never
//! names, so the log anonymiser can hash them like the other ids in the log.
//!
//! Outside a scope (tests, background tasks, the initialisation server) recording does nothing.
//! The scope follows the request's own task only: work moved to another thread has to go
//! through [`spawn_blocking`] to record anything.

use std::{
    future::Future,
    sync::{Arc, Mutex},
};

#[derive(Debug, Default, Clone, PartialEq)]
pub struct RequestCaller {
    /// The sync site the request authenticated as
    pub site_id: Option<i32>,
    /// The signed-in user whose session the request used
    pub user_id: Option<String>,
}

/// One request's caller, shared between the request's task and the log line written for it
#[derive(Debug, Default, Clone)]
pub struct RequestLogFields(Arc<Mutex<RequestCaller>>);

impl RequestLogFields {
    pub fn caller(&self) -> RequestCaller {
        self.0
            .lock()
            .map(|caller| caller.clone())
            .unwrap_or_default()
    }

    fn update(&self, f: impl FnOnce(&mut RequestCaller)) {
        if let Ok(mut caller) = self.0.lock() {
            f(&mut caller)
        }
    }
}

tokio::task_local! {
    static CURRENT: RequestLogFields;
}

/// Runs `future` (a request's handling) with `fields` as the request's caller
pub async fn scope<F: Future>(fields: RequestLogFields, future: F) -> F::Output {
    CURRENT.scope(fields, future).await
}

fn current() -> Option<RequestLogFields> {
    CURRENT.try_with(Clone::clone).ok()
}

/// Notes that the current request comes from sync site `site_id`
pub fn record_site(site_id: i32) {
    if let Some(fields) = current() {
        fields.update(|caller| caller.site_id = Some(site_id));
    }
}

/// Notes that the current request is made by user `user_id`
pub fn record_user(user_id: &str) {
    if let Some(fields) = current() {
        fields.update(|caller| caller.user_id = Some(user_id.to_string()));
    }
}

/// The current request's caller so far, if this runs inside a request's scope
pub fn current_caller() -> Option<RequestCaller> {
    current().map(|fields| fields.caller())
}

/// [`tokio::task::spawn_blocking`] that keeps the current request's scope, so the closure can
/// record who made the request
pub fn spawn_blocking<F, R>(f: F) -> tokio::task::JoinHandle<R>
where
    F: FnOnce() -> R + Send + 'static,
    R: Send + 'static,
{
    let fields = current();
    tokio::task::spawn_blocking(move || match fields {
        Some(fields) => CURRENT.sync_scope(fields, f),
        None => f(),
    })
}

#[cfg(test)]
mod test {
    use super::*;

    #[tokio::test]
    async fn records_the_caller_inside_a_scope() {
        let fields = RequestLogFields::default();
        scope(fields.clone(), async {
            record_site(12);
            record_user("user_a");
        })
        .await;

        assert_eq!(
            fields.caller(),
            RequestCaller {
                site_id: Some(12),
                user_id: Some("user_a".to_string()),
            }
        );
    }

    #[tokio::test]
    async fn recording_outside_a_scope_does_nothing() {
        record_site(12);
        record_user("user_a");
        assert_eq!(current_caller(), None);
    }

    #[tokio::test]
    async fn blocking_work_records_for_the_request_that_started_it() {
        let fields = RequestLogFields::default();
        scope(fields.clone(), async {
            spawn_blocking(|| record_site(7)).await.unwrap();
        })
        .await;

        assert_eq!(fields.caller().site_id, Some(7));
    }

    #[tokio::test]
    async fn requests_do_not_share_a_caller() {
        let first = RequestLogFields::default();
        let second = RequestLogFields::default();
        let (_, _) = tokio::join!(
            scope(first.clone(), async { record_site(1) }),
            scope(second.clone(), async { record_site(2) }),
        );

        assert_eq!(first.caller().site_id, Some(1));
        assert_eq!(second.caller().site_id, Some(2));
    }
}
