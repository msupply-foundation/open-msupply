use super::cells::{RowError, and_list};
use std::collections::HashSet;

/// A flag at most one record may hold, such as the default price list.
pub(super) struct OnlyOne<'a> {
    /// `the default price list`, `bob's default store`
    pub what: &'a str,
    /// `master list`
    pub kind: &'a str,
    pub column: &'a str,
}

pub(super) struct Holder {
    pub id: String,
    pub name: String,
    pub is_active: bool,
    /// Why it must keep the flag, e.g. `is used by an invoice`.
    pub locked: Option<String>,
}

#[derive(Default)]
pub(super) struct OnlyOneRows {
    /// Saved records the file has a row for.
    in_file: HashSet<String>,
    /// Rows that gave a record the flag.
    given: Vec<(RowError, String)>,
}

impl OnlyOneRows {
    pub fn found(&mut self, id: &str) {
        self.in_file.insert(id.to_string());
    }

    pub fn given(&mut self, error: RowError, id: &str) {
        self.given.push((error, id.to_string()));
    }

    pub fn gave(&self, id: &str) -> bool {
        self.given.iter().any(|(_, given)| given == id)
    }

    /// With more than one holder: an error on each row that gave one the flag, else on the sheet.
    pub fn finish(&mut self, flag: &OnlyOne<'_>, holders: &[Holder], sheet: &str) -> Vec<RowError> {
        self.finish_with(flag, holders, |message| {
            vec![RowError {
                sheet: sheet.to_string(),
                row: None,
                column: Some(flag.column.to_string()),
                message,
            }]
        })
    }

    /// As `finish`, with `no_row` placing the message when no row gave the flag.
    pub fn finish_with(
        &mut self,
        flag: &OnlyOne<'_>,
        holders: &[Holder],
        no_row: impl FnOnce(String) -> Vec<RowError>,
    ) -> Vec<RowError> {
        let given_rows = std::mem::take(&mut self.given);
        if holders.len() <= 1 {
            return Vec::new();
        }
        let given_ids: HashSet<&str> = given_rows.iter().map(|(_, id)| id.as_str()).collect();
        let (given, saved): (Vec<&Holder>, Vec<&Holder>) = holders
            .iter()
            .partition(|holder| given_ids.contains(holder.id.as_str()));
        if given.is_empty() {
            return no_row(self.sheet_message(flag, &saved));
        }
        given_rows
            .into_iter()
            // A later row may have taken the flag back.
            .filter_map(|(mut error, id)| {
                let this = given.iter().find(|holder| holder.id == id)?;
                error.message = self.row_message(flag, this, &given, &saved);
                Some(error)
            })
            .collect()
    }

    fn sheet_message(&self, flag: &OnlyOne<'_>, saved: &[&Holder]) -> String {
        let OnlyOne { what, kind, column } = flag;
        let mut message = format!(
            "{} are each already {what}, and only one {kind} can be",
            labels(saved)
        );
        let (kept, unlocked) = split_locked(saved);
        if kept.is_empty() {
            let add_rows = if saved
                .iter()
                .any(|holder| !self.in_file.contains(&holder.id))
            {
                ", adding a row for any not in this file"
            } else {
                ""
            };
            message += &format!(". Set {column} to FALSE for all but one{add_rows}");
            return message;
        }
        message += &format!(". {}", kept_sentences(flag, &kept));
        if !unlocked.is_empty() {
            message += &format!(
                ". Set {column} to FALSE for {}{}",
                labels(&unlocked),
                self.add_rows(&unlocked, &unlocked)
            );
        }
        message
    }

    fn row_message(
        &self,
        flag: &OnlyOne<'_>,
        this: &Holder,
        given: &[&Holder],
        saved: &[&Holder],
    ) -> String {
        let OnlyOne { what, kind, column } = flag;
        if saved.is_empty() {
            let both_or_all = if given.len() == 2 { "both" } else { "all" };
            return format!(
                "{} are {both_or_all} set as {what} in this file, and only one {kind} can be. Set {column} to FALSE for all but one",
                labels(given)
            );
        }
        let (kept, unlocked) = split_locked(saved);
        if !kept.is_empty() {
            let targets: Vec<&Holder> = given.iter().chain(&unlocked).copied().collect();
            return format!(
                "{}. Set {column} to FALSE for {}{}",
                kept_sentences(flag, &kept),
                labels(&targets),
                self.add_rows(&targets, &unlocked)
            );
        }
        let also_given: Vec<&Holder> = given
            .iter()
            .copied()
            .filter(|holder| holder.id != this.id)
            .collect();
        let is_or_are = if saved.len() == 1 { "is" } else { "are each" };
        let mut message = format!(
            "{} {is_or_are} already {what}, and only one {kind} can be",
            labels(saved)
        );
        if !also_given.is_empty() {
            message += &format!(". This file also sets {} as {what}", labels(&also_given));
        }
        let others: Vec<&Holder> = saved.iter().chain(&also_given).copied().collect();
        message += &format!(
            ". To make {} {what}, also set {column} to FALSE for {}{}",
            label(this),
            labels(&others),
            self.add_rows(&others, saved)
        );
        message
    }

    /// Asks for rows for the `saved` holders the file lacks.
    fn add_rows(&self, targets: &[&Holder], saved: &[&Holder]) -> String {
        let missing: Vec<&Holder> = saved
            .iter()
            .copied()
            .filter(|holder| !self.in_file.contains(&holder.id))
            .collect();
        match missing.as_slice() {
            [] => String::new(),
            [_] if targets.len() == 1 => ", adding a row for it".to_string(),
            [only] => format!(", adding a row for {}", only.name),
            _ => format!(", adding rows for {}", names(&missing)),
        }
    }
}

fn split_locked<'a>(saved: &[&'a Holder]) -> (Vec<&'a Holder>, Vec<&'a Holder>) {
    saved.iter().partition(|holder| holder.locked.is_some())
}

fn kept_sentences(flag: &OnlyOne<'_>, kept: &[&Holder]) -> String {
    let what = flag.what;
    kept.iter()
        .map(|holder| {
            format!(
                "{} is {what} and {}, so it must stay {what}",
                label(holder),
                holder.locked.as_deref().unwrap_or_default()
            )
        })
        .collect::<Vec<_>>()
        .join(". ")
}

/// Inactive records count too, so they're marked.
fn label(holder: &Holder) -> String {
    if holder.is_active {
        holder.name.clone()
    } else {
        format!("{} (inactive)", holder.name)
    }
}

fn labels(holders: &[&Holder]) -> String {
    and_list(
        &holders
            .iter()
            .map(|holder| label(holder))
            .collect::<Vec<_>>(),
    )
}

fn names(holders: &[&Holder]) -> String {
    and_list(
        &holders
            .iter()
            .map(|holder| &holder.name)
            .collect::<Vec<_>>(),
    )
}
