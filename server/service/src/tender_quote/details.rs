//! What loading and changing a quote both do with the supplier's text
//! (spec/procurement/sourcing/rules.md, "A quote's details" and "Manufacturers").

use std::collections::HashMap;

use repository::{NameFilter, NameRepository, RepositoryError, StorageConnection};

/// The three delivery methods the template lists, as the quote stores them, with the word the
/// template writes for each.
pub(crate) const DELIVERY_METHODS: [(&str, &str); 3] =
    [("SEA", "Sea"), ("AIR", "Air"), ("ROAD", "Road")];

/// Text compared ignoring capitals and extra spaces: trimmed, each run of spaces one space,
/// lower case.
pub(crate) fn match_key(text: &str) -> String {
    text.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

/// The delivery method as the quote stores it: `SEA`, `AIR` or `ROAD` when the text names one
/// of them, ignoring capitals and extra spaces, otherwise the text as given, trimmed.
pub(crate) fn delivery_method(text: &str) -> String {
    let key = match_key(text);
    DELIVERY_METHODS
        .iter()
        .find(|(_, word)| word.to_lowercase() == key)
        .map(|(stored, _)| stored.to_string())
        .unwrap_or_else(|| text.trim().to_string())
}

/// Open mSupply's manufacturers, to link a quote's manufacturer to the one of that name.
pub(crate) struct Manufacturers {
    /// Each name's match key, with the ids of the manufacturers that have it.
    by_key: HashMap<String, Vec<String>>,
}

impl Manufacturers {
    /// Every manufacturer name, as the store sees names.
    pub(crate) fn load(
        connection: &StorageConnection,
        store_id: &str,
    ) -> Result<Manufacturers, RepositoryError> {
        let mut by_key: HashMap<String, Vec<String>> = HashMap::new();
        for name in NameRepository::new(connection).query_by_filter(
            store_id,
            NameFilter {
                is_manufacturer: Some(true),
                ..Default::default()
            },
        )? {
            by_key
                .entry(match_key(&name.name_row.name))
                .or_default()
                .push(name.name_row.id);
        }
        Ok(Manufacturers { by_key })
    }

    /// The id of the one manufacturer whose name matches, ignoring capitals and extra spaces.
    /// None when no manufacturer, or more than one, has the name.
    pub(crate) fn link(&self, manufacturer: &str) -> Option<String> {
        match self.by_key.get(&match_key(manufacturer))?.as_slice() {
            [id] => Some(id.clone()),
            _ => None,
        }
    }

    /// Whether more than one manufacturer has the name, ignoring capitals and extra spaces, so
    /// a quote naming it can't be linked to one of them.
    pub(crate) fn has_several(&self, manufacturer: &str) -> bool {
        self.by_key
            .get(&match_key(manufacturer))
            .is_some_and(|ids| ids.len() > 1)
    }
}

#[cfg(test)]
mod test {
    use super::*;

    // OMS-REG-PRCM-SRC-07.41, .40
    #[test]
    fn delivery_method_matches_the_three_ignoring_capitals_and_spaces() {
        assert_eq!(delivery_method("sea "), "SEA");
        assert_eq!(delivery_method(" AIR"), "AIR");
        assert_eq!(delivery_method("Road"), "ROAD");
        assert_eq!(delivery_method(" Courier "), "Courier");
        assert_eq!(delivery_method("Sea then road"), "Sea then road");
    }

    // OMS-REG-PRCM-SRC-07.36
    #[test]
    fn a_manufacturer_links_only_to_one_name_that_matches() {
        let manufacturers = Manufacturers {
            by_key: HashMap::from([
                ("acorus, uk".to_string(), vec!["acorus".to_string()]),
                (
                    "maker".to_string(),
                    vec!["maker_1".to_string(), "maker_2".to_string()],
                ),
            ]),
        };
        assert_eq!(
            manufacturers.link("  ACORUS,   uk "),
            Some("acorus".to_string())
        );
        assert_eq!(manufacturers.link("Maker"), None);
        assert_eq!(manufacturers.link("Someone new"), None);
        assert!(manufacturers.has_several(" MAKER"));
        assert!(!manufacturers.has_several("Acorus, UK"));
        assert!(!manufacturers.has_several("Someone new"));
    }
}
