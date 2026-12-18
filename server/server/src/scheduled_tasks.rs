use service::service_provider::ServiceProvider;
use service::sync::CentralServerConfig;
use std::sync::Arc;
use std::time::Duration;
use tokio::task::JoinHandle;

pub fn spawn_scheduled_task_runner(
    service_provider: Arc<ServiceProvider>,
    interval_secs: u64,
) -> JoinHandle<()> {
    tokio::spawn(async move {
        scheduled_task_runner(service_provider, interval_secs).await;
    })
}

async fn scheduled_task_runner(service_provider: Arc<ServiceProvider>, interval_secs: u64) {
    let mut interval = actix_web::rt::time::interval(Duration::from_secs(interval_secs));

    loop {
        interval.tick().await;
        run_scheduled_tasks(&service_provider);
    }
}

/// One run of the scheduled tasks. Takes a connection from the pool for this run only and
/// gives it back when the run ends. The pool checks a connection before handing it out and
/// replaces a broken one, so after the database restarts the next run gets a working
/// connection. Holding one connection across runs would keep failing until the server was
/// restarted.
fn run_scheduled_tasks(service_provider: &ServiceProvider) {
    log::debug!("Processing Scheduled Tasks");
    if !CentralServerConfig::is_central_server() {
        // Email sending is only supported on the central server
        return;
    }

    let service_context = match service_provider.basic_context() {
        Ok(service_context) => service_context,
        Err(error) => {
            log::error!("Scheduled tasks: couldn't get a database connection: {error:?}");
            return;
        }
    };

    match service_provider
        .email_service
        .send_queued_emails(&service_context)
    {
        Ok(num) => {
            if num > 0 {
                log::info!("Sent {num} queued emails");
            }
        }
        Err(error) => log::error!("Error sending queued emails: {error:?}"),
    };
}

#[cfg(test)]
mod test {
    use super::*;
    use repository::{mock::MockDataInserts, test_db::setup_all};
    use service::{
        email::{EmailServiceError, EmailServiceTrait},
        service_provider::ServiceContext,
    };
    use std::sync::Mutex;

    /// Records which database connection each run of the email task was given.
    struct RecordingEmailService {
        connection_ids: Arc<Mutex<Vec<String>>>,
    }

    impl EmailServiceTrait for RecordingEmailService {
        fn test_connection(&self) -> Result<bool, EmailServiceError> {
            Ok(true)
        }

        fn send_queued_emails(&self, ctx: &ServiceContext) -> Result<usize, EmailServiceError> {
            self.connection_ids
                .lock()
                .unwrap()
                .push(ctx.connection.uuid().to_string());
            Ok(0)
        }
    }

    // A connection broken by a database restart must not be reused by the next run, so each
    // run takes its own connection from the pool instead of keeping one for the server's life.
    #[actix_web::test]
    async fn each_scheduled_run_takes_its_own_connection() {
        let (_, _, connection_manager, _) = setup_all(
            "each_scheduled_run_takes_its_own_connection",
            MockDataInserts::none(),
        )
        .await;
        CentralServerConfig::set_is_central_server_on_startup();

        let connection_ids = Arc::new(Mutex::new(Vec::new()));
        let mut service_provider = ServiceProvider::new(connection_manager);
        service_provider.email_service = Box::new(RecordingEmailService {
            connection_ids: connection_ids.clone(),
        });

        run_scheduled_tasks(&service_provider);
        run_scheduled_tasks(&service_provider);

        let connection_ids = connection_ids.lock().unwrap();
        assert_eq!(connection_ids.len(), 2);
        assert_ne!(connection_ids[0], connection_ids[1]);
    }
}
