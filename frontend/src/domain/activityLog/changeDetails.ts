import { t } from '@/intl';

// The Details column's lines from an entry's `from`/`to`; null when neither
// side is a JSON object. A `moved` line is one line of a "Tender lines moved"
// entry: the line's item code with its number before and after the move.
export type ChangeLine =
  | { key: string; kind: 'value'; value: unknown }
  | { key: string; kind: 'changed'; before: unknown; after: unknown }
  | { key: string; kind: 'removed'; before: unknown }
  | {
      key: string;
      kind: 'moved';
      itemCode: string;
      before: number;
      after: number;
    };

type MovedLine = { 'item-code': string; 'line-number': number };

const isMovedLines = (value: unknown): value is MovedLine[] =>
  Array.isArray(value) &&
  value.every(
    entry =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as Record<string, unknown>)['item-code'] === 'string' &&
      typeof (entry as Record<string, unknown>)['line-number'] === 'number'
  );

// A "Tender lines moved" entry's `lines`: the moved lines in the same order on
// both sides, each with its number before the move in `from` and after it in
// `to` (spec/procurement/items/rules.md, the log table). Null when the two
// sides aren't that shape, so the value reads as any other.
const movedLines = (
  key: string,
  before: unknown,
  after: unknown
): ChangeLine[] | null => {
  if (!isMovedLines(before) || !isMovedLines(after)) return null;
  if (before.length !== after.length) return null;
  const lines: ChangeLine[] = [];
  for (const [index, from] of before.entries()) {
    const to = after[index];
    if (from['item-code'] !== to['item-code']) return null;
    lines.push({
      key,
      kind: 'moved',
      itemCode: from['item-code'],
      before: from['line-number'],
      after: to['line-number'],
    });
  }
  return lines;
};

const tryParseObject = (
  value: string | null
): Record<string, unknown> | null => {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

export const describeChange = (
  from: string | null,
  to: string | null
): ChangeLine[] | null => {
  const fromObj = tryParseObject(from);
  const toObj = tryParseObject(to);
  // A deletion snapshot reads like a creation: the event label says which
  if (!toObj) return fromObj ? describeChange(null, from) : null;

  // `to` leads: the keys that name the record are written there first
  const keys = new Set([...Object.keys(toObj), ...Object.keys(fromObj ?? {})]);
  const lines: ChangeLine[] = [];
  for (const key of keys) {
    const before = fromObj?.[key];
    const after = toObj[key];
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    const moved = key === 'lines' ? movedLines(key, before, after) : null;
    if (moved) lines.push(...moved);
    else if (before != null && after != null)
      lines.push({ key, kind: 'changed', before, after });
    else if (before != null) lines.push({ key, kind: 'removed', before });
    else if (after != null) lines.push({ key, kind: 'value', value: after });
  }
  return lines.length ? lines : null;
};

/**
 * A moved line's Details text: the item code as its label, then its number
 * before and after the move ("PARA500: Line 2 to 1").
 */
export const movedLineText = (
  line: Extract<ChangeLine, { kind: 'moved' }>
): { label: string; text: string } => ({
  label: line.itemCode,
  text: `${t('label.line-number')} ${line.before} ${t('log.changed-to')} ${line.after}`,
});
