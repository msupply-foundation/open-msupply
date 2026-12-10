import { formatNumber } from '../../intl/formatNumber';
import { localisedDate } from '../../intl/formatDateTime';
import { t } from '../../intl';
import {
  inConfiguredOrder,
  multiOptionIds,
  orderOptionsHierarchically,
  resolveOptionName,
  topMostIds,
  typedCustomFieldValue,
  type CustomFieldDef,
  type OrderedOption,
  type ParsedCustomField,
} from './parse';

// Two renderings of the same stored value, because a table CELL and a read-only
// FIELD have opposite empty conventions:
//   • customFieldDisplayString — for a list COLUMN. Empty renders BLANK; a dash
//     in a cell reads as data (ui-standards § tables).
//   • customFieldFormText — for a labelled FIELD on a read tab. Empty renders a
//     DASH; blank space beside a label reads as a rendering fault, and the
//     reader can't tell "no value" from "failed to load".
// Keep both in step: a new value type needs a rendering in each.

/**
 * An option id's display name. An id no option resolves reads as "Unknown":
 * blank would pass for "not set" and hide that the record holds a value, and
 * "Deleted" would be wrong for an option that simply hasn't synced yet — the
 * client can't tell the two apart. Never the raw id.
 */
export const optionDisplayName = (
  def: CustomFieldDef,
  id: string,
  unknown?: string
): string => resolveOptionName(def, id) ?? unknown ?? t('label.unknown');

/**
 * What an option picker lists for a field holding `stored`: the options on
 * offer, plus each stored one that isn't — a deleted option under its name, an
 * id no option resolves as "Unknown" (optionDisplayName). So the picker shows
 * the value the record really holds, locked or not, and it can be changed away
 * from; dropping it would show an empty control over a value that is there.
 */
export const pickerOptions = (
  def: CustomFieldDef,
  stored: readonly string[]
): OrderedOption[] => {
  const held = new Set(stored.filter(Boolean));
  const known = new Set(def.options.map(o => o.id));
  const unknown = [...held]
    .filter(id => !known.has(id))
    .map(id => ({
      option: {
        id,
        key: id,
        name: t('label.unknown'),
        parentOptionId: null,
        deletedDatetime: null,
      },
      depth: 0,
    }));
  return [
    ...orderOptionsHierarchically(
      def.options.filter(o => !o.deletedDatetime || held.has(o.id))
    ),
    ...unknown,
  ];
};

// A field's stored value as a DISPLAY STRING, chosen by kind
// (spec/ui-standards/ custom-fields › value types) — used by list columns.
// Localises numbers and dates; resolves an option id to its name. boolean and
// unsupported are handled richer/absent by their surfaces, so here a boolean is
// a plain check mark and unsupported is blank. Imports i18n, so it is NOT in
// the pure parser. `unknownOption` is what an unresolvable option id reads as
// (optionDisplayName); an export passes '' so a file gets no translated word
// where data should be.
export const customFieldDisplayString = (
  field: ParsedCustomField,
  raw: unknown,
  unknownOption?: string
): string => {
  // Shape-matched or nothing: a stored value that isn't what its value type
  // means reads as unset rather than as a coerced guess (parse ›
  // typedCustomFieldValue).
  const value = typedCustomFieldValue(field, raw);
  if (value == null || value === '') return '';
  switch (field.kind) {
    case 'boolean':
      return value ? '✓' : '';
    case 'number': {
      const n = typeof value === 'number' ? value : Number(value);
      return Number.isFinite(n) ? formatNumber(n) : '';
    }
    case 'date':
      return localisedDate(String(value));
    case 'option':
      return optionDisplayName(field.def, String(value), unknownOption);
    case 'multiOption': {
      // The TOP-MOST stored ids only: a stored parent stands for its subtree,
      // so it reads as the parent — the shorter true statement, and one that
      // doesn't rewrite itself when an option is added beneath it. Configured
      // order, comma-joined, as the value would be read aloud. An id no option
      // resolves reads as `unknownOption`, or is dropped when that is ''.
      const ids = multiOptionIds(value);
      const names = inConfiguredOrder(
        field.def.options,
        topMostIds(field.def.options, ids)
      ).map(id => optionDisplayName(field.def, id, unknownOption));
      return names.filter(Boolean).join(', ');
    }
    case 'text':
      return String(value);
    case 'unsupported':
      return '';
  }
};

/** What an empty read-only field shows — see the note above. */
export const EMPTY_FIELD_VALUE = '—';

/**
 * A field's stored value as the text of a read-only LABELLED VALUE (the read
 * tab's single column). Unset — or a value type this client can't render —
 * shows the empty mark. A boolean reads as Yes/No, which is what a
 * never-editable flag should say: a disabled checkbox cannot distinguish
 * "false" from "not set", and this does.
 */
export const customFieldFormText = (
  field: ParsedCustomField,
  raw: unknown
): string => {
  const value = typedCustomFieldValue(field, raw);
  if (value == null || value === '') return EMPTY_FIELD_VALUE;
  if (field.kind === 'boolean')
    return value ? t('messages.yes') : t('messages.no');
  return customFieldDisplayString(field, raw) || EMPTY_FIELD_VALUE;
};
