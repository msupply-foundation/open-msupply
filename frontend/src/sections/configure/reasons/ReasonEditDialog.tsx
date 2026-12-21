import { createSignal, Show, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextField } from '@/ui/elements/inputs/TextField';
import { Select } from '@/ui/elements/selectors/Select';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import { ActiveToggle } from '../shared/ActiveStatus';
import type { SaveOutcome } from '../shared/saveOutcome';
import {
  InsertCentralReasonOption,
  UpdateCentralReasonOption,
} from './reasons.generated';
import {
  canSaveReason,
  draftFromReason,
  insertInput,
  insertReasonOutcome,
  isReasonType,
  newReasonDraft,
  REASON_TYPE_LABEL_KEYS,
  REASON_TYPES,
  updateInput,
  updateReasonOutcome,
  type ReasonDraft,
  type ReasonField,
  type ReasonOption,
  type ReasonType,
} from './reasonEditor';

/*
 * Add a reason, or change one: the kind of event it explains (its type), its
 * wording, and whether it is active (a reason is never deleted). Saved when
 * the user confirms; a rule the server names shows its message beside the
 * field it concerns.
 */
export const ReasonEditDialog = (props: {
  storeId: string;
  /** The reason being changed; absent to add one. */
  reason?: ReasonOption;
  /** The type a new reason starts as: the one the list is showing. */
  initialType: ReasonType | undefined;
  onClose: () => void;
  onSaved: () => void;
}) => {
  // Seeded once: the owner mounts this only while open, so a rejected save
  // keeps what the user entered.
  const [draft, setDraft] = createSignal<ReasonDraft>(
    untrack(() =>
      props.reason
        ? draftFromReason(props.reason)
        : newReasonDraft(generateUUID(), props.initialType)
    )
  );
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: ReasonField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: ReasonField | 'form') =>
    error()?.field === field ? error()?.message : undefined;
  const update = (patch: Partial<ReasonDraft>) => {
    setDraft({ ...draft(), ...patch });
    // A taken reason is about the pair (type, wording): changing either
    // clears its message.
    const field = error()?.field;
    if (field && field !== 'form') setError(undefined);
  };

  const typeOptions = REASON_TYPES.map(type => ({
    value: type,
    label: t(REASON_TYPE_LABEL_KEYS[type]),
  }));

  const show = (outcome: SaveOutcome<ReasonField>) => {
    switch (outcome.kind) {
      case 'saved':
        props.onSaved();
        return;
      case 'rejected':
        setError({ field: outcome.field, message: t(outcome.messageKey) });
        return;
      case 'rejected-unknown':
        setError({
          field: 'form',
          message: `${t('configure.reasons.error-saving')} ${outcome.description}`,
        });
        return;
      case 'failed':
        return;
    }
  };

  const save = async () => {
    if (saving() || !canSaveReason(draft())) return;
    setSaving(true);
    setError(undefined);
    const reason = props.reason;
    const outcome = reason
      ? updateReasonOutcome(
          await graphqlFetch(UpdateCentralReasonOption, {
            storeId: props.storeId,
            input: updateInput(reason, draft()),
          })
        )
      : insertReasonOutcome(
          await graphqlFetch(InsertCentralReasonOption, {
            storeId: props.storeId,
            input: insertInput(draft()),
          })
        );
    setSaving(false);
    show(outcome);
  };

  return (
    <RecordEditDialog
      title={
        props.reason
          ? t('configure.reasons.edit-title')
          : t('configure.reasons.add')
      }
      testId="reason-edit-modal"
      saving={saving()}
      canSave={canSaveReason(draft())}
      error={errorOn('form')}
      errorTestId="reason-save-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('label.type')} required>
        <Select
          label={t('label.type')}
          hideLabel
          required
          width="full"
          testId="reason-type-select"
          disabled={saving()}
          options={typeOptions}
          value={draft().type}
          error={errorOn('type')}
          onValueChange={type => {
            if (isReasonType(type)) update({ type });
          }}
        />
      </FieldRow>
      <FieldRow label={t('label.reason')} required>
        <TextField
          label={t('label.reason')}
          hideLabel
          required
          width="full"
          data-testid="reason-text-input"
          errorTestId="reason-text-error"
          disabled={saving()}
          value={draft().reason}
          error={errorOn('reason')}
          onInput={e => update({ reason: e.currentTarget.value })}
        />
      </FieldRow>
      <Show when={props.reason}>
        <ActiveToggle
          testId="reason-active-toggle"
          disabled={saving()}
          checked={draft().isActive}
          onChange={isActive => update({ isActive })}
          help={t('configure.reasons.inactive-help')}
        />
      </Show>
    </RecordEditDialog>
  );
};
