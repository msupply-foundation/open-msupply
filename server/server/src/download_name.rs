//! The name a browser saves a download under (#2990).
//!
//! A plain `filename="…"` parameter can only carry ASCII safely: browsers read header
//! values as Latin-1, so a Lao or Dari name sent there as UTF-8 comes back with each
//! letter turned into two or three symbols (`ລ` becomes `àº¥`). A name with letters
//! outside ASCII also goes out as `filename*=UTF-8''<percent-encoded name>` (RFC 6266,
//! RFC 5987), which browsers and both front ends prefer when it is there, next to an
//! ASCII stand-in in `filename` for anything that only reads the plain form.

use actix_web::http::header::{
    Charset, ContentDisposition, DispositionParam, DispositionType, ExtendedValue,
};

/// The `Content-Disposition` for a file served under `name`. Every route that names a
/// download builds its header here, so no name reaches the plain `filename` unencoded.
pub(crate) fn content_disposition(disposition: DispositionType, name: &str) -> ContentDisposition {
    let mut parameters = vec![DispositionParam::Filename(ascii_stand_in(name))];
    if !name.is_ascii() {
        parameters.push(DispositionParam::FilenameExt(ExtendedValue {
            charset: Charset::Ext("UTF-8".to_string()),
            language_tag: None,
            value: name.as_bytes().to_vec(),
        }));
    }
    ContentDisposition {
        disposition,
        parameters,
    }
}

/// `name` with each run of letters outside ASCII (and any control character) replaced
/// by one `_`, so the date, time, store code and extension around a report's name
/// survive: `20261201_204349_GRY_ລາຍການ.xlsx` becomes `20261201_204349_GRY__.xlsx`.
fn ascii_stand_in(name: &str) -> String {
    let mut stand_in = String::with_capacity(name.len());
    let mut in_run = false;
    for c in name.chars() {
        if c.is_ascii() && !c.is_ascii_control() {
            stand_in.push(c);
            in_run = false;
        } else if !in_run {
            stand_in.push('_');
            in_run = true;
        }
    }
    stand_in
}

#[cfg(test)]
mod tests {
    use super::*;
    use actix_web::http::header::{HeaderValue, TryIntoHeaderValue};

    fn header(disposition: DispositionType, name: &str) -> HeaderValue {
        content_disposition(disposition, name)
            .try_into_value()
            .unwrap()
    }

    /// The file name a browser takes from the header: `filename*` when it is there,
    /// otherwise `filename`, as RFC 6266 §4.3 says.
    fn name_a_browser_saves(header: &HeaderValue) -> String {
        let parsed = ContentDisposition::from_raw(header).unwrap();
        match parsed.get_filename_ext() {
            Some(ext) => String::from_utf8(ext.value.clone()).unwrap(),
            None => parsed.get_filename().unwrap().to_string(),
        }
    }

    #[test]
    fn an_english_name_is_sent_as_it_is() {
        let header = header(
            DispositionType::Inline,
            "20261201_204349_GRY_Expiring Items.xlsx",
        );
        assert_eq!(
            header.to_str().unwrap(),
            r#"inline; filename="20261201_204349_GRY_Expiring Items.xlsx""#
        );
    }

    #[test]
    fn a_non_english_name_survives_the_browser() {
        for name in [
            // A Laos report, a Laos form and the Afghanistan stock delivery record (#2990)
            "20261201_203525_GRY_ລາຍການຕາມຊື່ (ຕາຕະລາງໄຂວ້).xlsx",
            "20261201_204349_GRY_ໃບຈ່າຍສິນຄ້າອອກສາງ.pdf",
            "20261201_212326_GRY_سند تسلیمی موجودی.xlsx",
            "Réception du 3 décembre.pdf",
        ] {
            let header = header(DispositionType::Attachment, name);
            // Every byte of the header is ASCII, so no client can misread it
            assert!(header.to_str().is_ok(), "{name}: {header:?}");
            assert_eq!(name_a_browser_saves(&header), name);
        }
    }

    #[test]
    fn the_plain_name_keeps_everything_around_the_non_english_part() {
        let header = header(
            DispositionType::Inline,
            "20261201_203525_GRY_ລາຍການຕາມຊື່ (ຕາຕະລາງໄຂວ້).xlsx",
        );
        let parsed = ContentDisposition::from_raw(&header).unwrap();
        assert_eq!(
            parsed.get_filename(),
            Some("20261201_203525_GRY__ (_).xlsx")
        );
    }

    #[test]
    fn quotes_and_control_characters_cannot_break_the_header() {
        let header = header(DispositionType::Attachment, "a \"quoted\"\nname.pdf");
        let parsed = ContentDisposition::from_raw(&header).unwrap();
        assert_eq!(parsed.get_filename(), Some("a \"quoted\"_name.pdf"));
        assert!(parsed.get_filename_ext().is_none());
    }
}
