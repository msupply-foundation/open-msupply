import type { GraphqlResult } from '@/api/graphql';
import type { LocaleKey } from '@/intl';

/*
 * Mapping a central-record mutation's result onto what its dialog shows
 * (#3326). The central-record mutations (insertUnit, updateUnit, and the lists
 * after them) answer with the saved node or an error object whose
 * `error.__typename` names the rule the save broke (`CentralUnitNameRequired`,
 * `UniqueValueViolation`, …). Each list declares, for each rule, the field
 * the message belongs beside and its message; this turns a result into that.
 *
 * Pure, so each list's table of rules is pinned by a unit test
 * (units/unitEditor.test.ts).
 */

/** Where a rule's message goes: beside one of the form's fields, or — for a
 *  rule about the whole record (it vanished, it was added twice) — in the
 *  dialog's banner. */
export interface ErrorRule<F extends string> {
  field: F | 'form';
  messageKey: LocaleKey;
}

/** The error typenames a mutation's response union can carry. */
export type ErrorTypename<R> = R extends {
  error: { __typename: infer T extends string };
}
  ? T
  : never;

export type SaveOutcome<F extends string> =
  | { kind: 'saved' }
  /** A rule the server named: its message, and where it goes. */
  | { kind: 'rejected'; field: F | 'form'; messageKey: LocaleKey }
  /** A rule this list has no message for: the server's own description, in
   *  the banner (a newer server, an unexpected rule). */
  | { kind: 'rejected-unknown'; description: string }
  /** Transport or unexpected failure — already shown by the global modal. */
  | { kind: 'failed' };

/** The error object of a rejected save, or undefined for a saved node. */
const errorOf = (answer: {
  __typename: string;
}): { __typename: string; description: string } | undefined => {
  if (!('error' in answer)) return undefined;
  const error = answer.error;
  return typeof error === 'object' &&
    error !== null &&
    '__typename' in error &&
    typeof error.__typename === 'string' &&
    'description' in error &&
    typeof error.description === 'string'
    ? { __typename: error.__typename, description: error.description }
    : undefined;
};

export const saveOutcome = <
  D,
  R extends { __typename: string },
  F extends string,
>(
  result: GraphqlResult<D>,
  /** The mutation's response, out of the result's data. */
  response: (data: D) => R,
  rules: Record<ErrorTypename<R>, ErrorRule<F>>
): SaveOutcome<F> => {
  if (result.kind !== 'success') return { kind: 'failed' };
  const error = errorOf(response(result.data));
  if (!error) return { kind: 'saved' };
  const rule = Object.entries<ErrorRule<F>>(rules).find(
    ([typename]) => typename === error.__typename
  )?.[1];
  return rule
    ? { kind: 'rejected', field: rule.field, messageKey: rule.messageKey }
    : { kind: 'rejected-unknown', description: error.description };
};
