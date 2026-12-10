# French (`fr`) translation guide

Read by the `translate` skill before drafting French.

**The French PMs' rules and glossary,
[`FR_translation_rules_and_glossary.html`](FR_translation_rules_and_glossary.html), take
precedence.** It is their Google Doc, downloaded as-is: to update it, download the doc again
(File → Download → Web page) and replace the file, and never edit it by hand. Read it first. Its
"Non utilisé" column lists words to avoid, and its ten rules cover:

- gendered forms;
- short labels;
- the spaced slash in _Unités / Cond._;
- error-message wording;
- import/export vs upload/download;
- accents;
- capitals;
- words left in English (_Legacy_, brand names);
- confirmation buttons;
- generic words such as _Quantité_.

This file only adds what the glossary doesn't cover:

- the house style taken from the catalog;
- terms settled since the glossary was written;
- the `fr-DJ` watch list;
- open questions for the PMs;
- likely errors in existing strings.

Where this file and the glossary disagree, the glossary wins. Fix this file to match it.

## House style not covered by the glossary

- **Formal _vous_** throughout (109 strings use _vous/votre/veuillez_, none use _tu_).
  Requests are phrased _Veuillez …_.
- **Buttons use the infinitive**: _Ajouter_, _Créer une livraison_, _Finaliser_.
- **Statuses and short log entries use the masculine**, like the glossary's status table
  (_Créé_, _Alloué_, _Prêt pour envoi_), even where the record is a feminine noun.
- **French punctuation**: a space before `:` (_Note : …_), `?` and `!`.
- **Shortened forms already in the catalog**, beyond the glossary's _Cond._ and _CMM_:
  - _Qté_ for quantité;
  - _Réf._ for référence;
  - _nb_ for nombre.

  Shorten only where the usage shows a column header, chip or tight label. Write the word in
  full in sentences (`messages.`, `error.`, `description.`).

- **Units go in parentheses after the noun**: _Stock (unités)_, _Utilisable (unités)_.

## Terms the glossary doesn't cover

| English                                            | French                                                         | Notes                                                                                  |
| -------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| shipment                                           | livraison                                                      |                                                                                        |
| location (storage)                                 | emplacement                                                    | _localisation_ only for geolocation                                                    |
| sync / synchronise                                 | synchronisation / synchroniser                                 |                                                                                        |
| immunisation programme                             | programme de vaccination                                       |                                                                                        |
| cold chain                                         | chaîne du froid                                                |                                                                                        |
| dispensing                                         | délivrance                                                     | see open questions                                                                     |
| dispensing record                                  | prescription                                                   | catalog majority; avoid _record de délivrance_                                         |
| prescription request (prescriber's order)          | ordonnance                                                     | James, 2026-10-29: use until the PMs decide; see open questions                        |
| dispensary                                         | dispensaire                                                    |                                                                                        |
| activity (formerly campaign)                       | campagne                                                       | James, 2026-10-29: keep the catalog's _campagne_ (not _activité_) until the PMs decide |
| barcode                                            | code-barres (pl. codes-barres)                                 | the catalog is split with _code-barre_                                                 |
| discount                                           | remise                                                         | vs _réduction_ in two labels                                                           |
| wastage                                            | perte (adjustments), taux de déperdition (wastage rate)        |                                                                                        |
| reason (adjustment, log)                           | motif                                                          | see open questions                                                                     |
| donor (funding)                                    | donateur                                                       | see open questions                                                                     |
| pair / pairing (scanner)                           | appairer / appairage                                           |                                                                                        |
| maintenance mode / processors                      | mode maintenance / processeurs                                 |                                                                                        |
| auto-allocate                                      | allouer automatiquement                                        | vs _affecter_ in `messages.stock-expired`                                              |
| sheet (Excel worksheet)                            | feuille                                                        |                                                                                        |
| workbook (Excel file)                              | classeur Excel                                                 |                                                                                        |
| import / export (data screen)                      | importation / exportation                                      | the screen name; see open questions                                                    |
| count chips: N new / updated / deleted / unchanged | N ajout(s) / mise(s) à jour / suppression(s) / sans changement | nouns, so they agree with any table's records; see open questions                      |
| change badges: New / Updated / Deleted / Unchanged | Ajout / Mise à jour / Suppression / Sans changement            | `label.change-*`, the same nouns as the count chips; not `label.new` (_Créé_)          |
| change badge: Restored                             | Restauration                                                   | `label.change-restored`, a deleted record brought back                                 |
| Change (the kind of change, a column header)       | Type de modification                                           | `label.change-kind`; `label.change` is a stock quantity's _Variation (unités)_         |
| dispense (verb, button) / a dispense (noun)        | Délivrer / délivrance                                          | 2026-11-26 drafts; also "Give {{quantity}}" on the Simple screen                       |
| unnamed patient                                    | patient anonyme                                                | 2026-11-26 drafts; see open questions                                                  |
| medicine(s) (Simple dispensing screen)             | article(s)                                                     | glossary lists _médicament_ as Non utilisé; see open questions                         |
| amount (of a medicine, Simple screen)              | quantité                                                       | `label.amount` _Montant_ is money; don't reuse it for quantities                       |
| recorded consumption                               | consommation constatée                                         | avoids the Non utilisé verb _enregistrer_                                              |
| delivery lead time                                 | délai de livraison                                             |                                                                                        |
| tag (store tag)                                    | étiquette                                                      | from `label.tag-colour`; also the word for printed labels                              |
| common medicines                                   | articles courants                                              | settled 2026-11-26 (Simple screen common medicines editor)                             |

### Terms settled for the Health Supply Hub settings (2026-11-27)

- **integration user** → _utilisateur d'intégration_
- **custom server** → _serveur personnalisé_
- **live (HSH, against a test server)** → _serveur de production_

### Terms settled in the v3.5.0-RC backlog drafts (2026-12-02)

- **device location (GPS)** → _localisation_; "no location recorded" → _Aucune localisation renseignée_ (avoids _enregistrer_)
- **packs (a count shown as "80 packs of 50 Vial")** → _Conditionnements_, not _Nb de cond._
- **Line# / Internal Line ID** (quote template column names) stay in English

### Terms settled in the v3.5.0-RC gap fill (2026-12-09)

- **procurement officer** → _agent des achats_, paired with _approbateur des achats_ (to confirm with the PMs: _chargé des achats_ and _responsable des achats_ are the alternatives)
- **bid template** → _modèle d'offre_, as the existing `tender.sourcing.*_bid` strings say; the bid vs quote question below still stands

## `fr-DJ` (Djibouti) watch list

`fr-DJ` is a hand-maintained overlay. The skill never writes to it. When a new French string
uses one of the words below, flag it to the developer as a possible `fr-DJ` override. Djibouti
replaces:

| `fr`                    | `fr-DJ`          |
| ----------------------- | ---------------- |
| conditionnement / cond. | boîte(s)         |
| livraison entrante      | bon de livraison |
| livraison sortante      | sortie de stock  |
| commande interne        | bon de commande  |
| consultation            | visite           |

## Open questions for the PMs

- **bid vs quote** (tenders, 2026-11): an RFT's responses are bids and an RFQ's quotes, on screen. Drafts use _soumission_ (to bid: _soumissionner_) for bid and the catalog's _offre_ for quote. `tender.sourcing.lines-bid` already says _offre_ for bid (_Lignes avec offre_): the PMs should decide whether bids keep their own word.
  These questions aren't settled by the glossary. Each lists where the variants appear; where the
  drafts had to choose, the choice is noted.

- **A draft on Health Supply Hub** (tenders, 2026-12): HSH's own draft state, which suppliers can't see (`tender.sourcing.hsh-draft-line`, `upload-next-draft`, `uploaded-to-hsh-draft`). The glossary's _Créé_ is for open mSupply's Draft status, so the drafts use _en brouillon_ here. The PMs should confirm.

- **_médicament_ on the Simple dispensing screen.** The English says "medicine" on purpose there
  (`label.medicines`, `heading.choose-medicines`, `messages.no-common-medicines` and others), and
  _médicament_ is the natural word, but the glossary lists it as Non utilisé (for Item). The
  2026-11-26 drafts follow the glossary with _article(s)_; the PMs may want an exception.
- **"Visit" on the Simple screen.** _Visite_ is Non utilisé (Encounter). The drafts use
  _consultation_ as the catalog does (`messages.print-dispensed-visit-only`), or reword around
  it (_Délivrance impossible._).
- **Unnamed patient**: _patient anonyme_ vs the literal _patient sans nom_.
- **save: _enregistrer_ vs _sauvegarder_** (2026-12): the glossary prescribes _Sauvegarder_ and lists _Enregistrer_ as Non utilisé, but the catalog is split 93 to 92, and `common.save` itself says _Enregistrer_ (also `button.save-draft`, `stocktake.line-edit.save-errors`). New drafts use _sauvegarder_ (`tender.items.move-failed`: _Sauvegarde du déplacement impossible._). Changing the existing strings is a terminology update for the PMs to ask for.
- **Count chips as nouns** (`label.count-new`, `-updated`, `-deleted`, `-unchanged`): _3 ajouts_, _3 suppressions_ read the same for feminine records (_unités_). The fallback is the masculine _3 nouveaux_, _3 supprimés_.
- **Importation et exportation vs Import et export** (`central-data`, a Manage menu entry): the drafts use the longer form, matching the catalog's other import nouns. The short form may fit the menu better.
- **prescription vs ordonnance**: the prescription-request screens need two words. The drafts
  use _ordonnance_ for the prescriber's request and keep _prescription_ for the dispensing
  record, as the catalog already does. `nav.dispensary.prescription` says _Ordonnances_ but
  opens dispensing records, so it now clashes. `button.new-dispensing-record` (_Nouveau record
  de délivrance_) and `label.create-prescription` (_Créer un enregistrement de délivrance_) use
  a third and a fourth wording.
- **activity vs campagne**: the English renamed campaigns to activities. French keeps
  _campagne_ for old and new strings until the PMs decide whether to move to _activité_.
- **reason**: _raison_ (22) vs _motif_ (6). _Motif_ is the usual word for an adjustment reason.
- **donor**: _donneur_ (most labels) vs _donateur_ (`heading.donor-name`). For funding,
  _donateur_ (or _bailleur_) is usual; _donneur_ suggests a blood or organ donor.
- **facility**: _site_ vs _structure_ vs _installation_ vs _Facilité_. The glossary's _Type de
  dépôt_ for "Facility Type" suggests _dépôt_.
- **expected delivery date**: _estimée_ (`label.expected-delivery-date`) vs _prévue_
  elsewhere. The drafts use _prévue_.
- **service charges**: _Frais additionnels_ (`heading.service-charges`) vs _Frais de service_
  (the majority, used by the drafts).

## Likely errors in existing translations

Found while drafting. The skill doesn't fix these; they're for the PMs.

- `label.price-per-pack-after-discount` / `-before-discount` say _Prix par unité_ (per unit)
  for "per pack".
- `label.facility` = _Facilité_, a false friend.
- `label.expired-stock` = _Expiration des stocks_; it should be _Stock expiré_.
- `label.to-confirmed-datetime` = _Date à confirmer_, which isn't what "to confirmed date"
  means.
- `heading.enter-values-manually` = _Continuer sans variante_, which doesn't match the English.
- `label.cancel-prescription` = _Annulé prescription_; it should be _Annuler la prescription_.
- Typos: `label.ancillary-of` _Auxiilaire_, `label.ancillary-item` _auxiliare_,
  `heading.stores` / `nav.manage.stores` _Dépots_, `server-error.NotThisStoreRnRForm`
  _dépot_.
- Out of date against changed English: `messages.confirm-delete-plugin` and
  `messages.plugin-deleted-successfully` leave out "it stays active until the server
  restarts".
- `error.site-has-stores` spells _dépots_ without the circumflex: _dépôts_.
