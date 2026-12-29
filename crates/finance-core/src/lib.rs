//! Núcleo de Finance Desk: reglas financieras y persistencia, sin dependencias de interfaz.
pub mod accounts;
pub mod api;
pub mod backup;
pub mod budgets;
pub mod calendar;
pub mod categories;
pub mod currencies;
pub mod db;
pub mod demo;
pub mod error;
pub mod money;
pub mod notifications;
pub mod overview;
pub mod pdf;
pub mod recurring;
pub mod reports;
pub mod savings;
pub mod schedule;
pub mod search;
pub mod settings;
pub mod subscriptions;
pub mod sync;
pub mod transactions;
pub mod transfer;
pub mod validate;

pub use api::App;
pub use error::{AppError, Result};
