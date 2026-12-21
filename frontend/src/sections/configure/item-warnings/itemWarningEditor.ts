import type { GraphqlResult } from '@/api/graphql';
import type { ErrorRule, ErrorTypename } from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralItemWarningsResult,
  InsertCentralItemWarningResult,
  InsertCentralItemWarningVariables,
  UpdateCentralItemWarningResult,
  UpdateCentralItemWarningVariables,
} from './itemWarnings.generated';

/*
 * Configure › Item warnings — the editor's logic, pure so it is pinned by
 * tests (itemWarningEditor.test.ts): the draft, what each save sends, and
 * where each rule the server can name shows its message. Units' shape
 * (units/unitEditor.ts), without a delete or an inactive state: the server
 * has neither yet (a remote site has no way to apply one).
 */

export type Warning =
  CentralItemWarningsResult['centralServer']['itemWarning']['warnings']['nodes'][number];

/** The fields the dialog edits: the insert input. */
export type WarningDraft = InsertCentralItemWarningVariables['input'];

/** The form's fields a rule's message can go beside. */
export type WarningField = 'code' | 'warningText';

/** The warnings in the order the list shows them: by code (as the server
 *  sends them), then by text for those with the same or no code. */
export const sortedWarnings = (warnings: readonly Warning[]): Warning[] =>
  [...warnings].sort(
    (a, b) =>
      a.code.localeCompare(b.code, undefined, { numeric: true }) ||
      a.warningText.localeCompare(b.warningText)
  );

export const newWarningDraft = (id: string): WarningDraft => ({
  id,
  code: '',
  warningText: '',
});

export const draftFromWarning = (warning: Warning): WarningDraft => ({
  id: warning.id,
  code: warning.code,
  warningText: warning.warningText,
});

/** Save is offered once there is the warning's text. The server checks it too
 *  (CentralWarningTextRequired); a code is optional, but no two warnings
 *  share one. */
export const canSaveWarning = (draft: WarningDraft): boolean =>
  draft.warningText.trim().length > 0;

export const insertInput = (
  draft: WarningDraft
): InsertCentralItemWarningVariables['input'] => ({
  id: draft.id,
  code: draft.code.trim(),
  warningText: draft.warningText.trim(),
});

/** An edit sends only the fields that changed: a field left out keeps its
 *  saved value. */
export const updateInput = (
  warning: Warning,
  draft: WarningDraft
): UpdateCentralItemWarningVariables['input'] => {
  const input: UpdateCentralItemWarningVariables['input'] = { id: warning.id };
  const code = draft.code.trim();
  if (code !== warning.code) input.code = code;
  const warningText = draft.warningText.trim();
  if (warningText !== warning.warningText) input.warningText = warningText;
  return input;
};

type WarningErrorTypename = ErrorTypename<
  InsertCentralItemWarningResult['centralServer']['itemWarning']['insertWarning']
>;

/** Where each rule the server can name shows its message — one table, as
 *  insertWarning and updateWarning answer with the same errors. */
export const WARNING_RULES: Record<
  WarningErrorTypename,
  ErrorRule<WarningField>
> = {
  CentralWarningTextRequired: {
    field: 'warningText',
    messageKey: 'configure.item-warnings.text-required',
  },
  UniqueValueViolation: {
    field: 'code',
    messageKey: 'configure.item-warnings.code-taken',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.item-warnings.already-exists',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.item-warnings.not-found',
  },
};

export const insertWarningOutcome = (
  result: GraphqlResult<InsertCentralItemWarningResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.itemWarning.insertWarning,
    WARNING_RULES
  );

export const updateWarningOutcome = (
  result: GraphqlResult<UpdateCentralItemWarningResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.itemWarning.updateWarning,
    WARNING_RULES
  );
