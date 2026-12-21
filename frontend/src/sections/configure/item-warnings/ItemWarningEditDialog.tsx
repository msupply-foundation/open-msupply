import { createSignal, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { TextField } from '@/ui/elements/inputs/TextField';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import type { SaveOutcome } from '../shared/saveOutcome';
import {
  InsertCentralItemWarning,
  UpdateCentralItemWarning,
} from './itemWarnings.generated';
import {
  canSaveWarning,
  draftFromWarning,
  insertInput,
  insertWarningOutcome,
  newWarningDraft,
  updateInput,
  updateWarningOutcome,
  type Warning,
  type WarningDraft,
  type WarningField,
} from './itemWarningEditor';

/*
 * Add an item warning, or change one: its code and its text. Saved when the
 * user confirms; a rule the server names shows its message beside the field
 * it concerns. No delete: the server has none yet.
 */
export const ItemWarningEditDialog = (props: {
  storeId: string;
  /** The warning being changed; absent to add one. */
  warning?: Warning;
  onClose: () => void;
  onSaved: () => void;
}) => {
  // Seeded once: the owner mounts this only while open, so a rejected save
  // keeps what the user entered.
  const [draft, setDraft] = createSignal<WarningDraft>(
    untrack(() =>
      props.warning
        ? draftFromWarning(props.warning)
        : newWarningDraft(generateUUID())
    )
  );
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: WarningField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: WarningField | 'form') =>
    error()?.field === field ? error()?.message : undefined;
  const update = (patch: Partial<WarningDraft>) => {
    setDraft({ ...draft(), ...patch });
    // Changing the field a message is about clears it.
    const field = error()?.field;
    if (field && field !== 'form' && field in patch) setError(undefined);
  };

  const show = (outcome: SaveOutcome<WarningField>) => {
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
          message: `${t('configure.item-warnings.error-saving')} ${outcome.description}`,
        });
        return;
      case 'failed':
        // Already shown by the global modal; what was entered stays.
        return;
    }
  };

  const save = async () => {
    if (saving() || !canSaveWarning(draft())) return;
    setSaving(true);
    setError(undefined);
    const warning = props.warning;
    const outcome = warning
      ? updateWarningOutcome(
          await graphqlFetch(UpdateCentralItemWarning, {
            storeId: props.storeId,
            input: updateInput(warning, draft()),
          })
        )
      : insertWarningOutcome(
          await graphqlFetch(InsertCentralItemWarning, {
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
        props.warning
          ? t('configure.item-warnings.edit')
          : t('configure.item-warnings.add')
      }
      testId="item-warning-edit-modal"
      saving={saving()}
      canSave={canSaveWarning(draft())}
      error={errorOn('form')}
      errorTestId="item-warning-save-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('label.code')}>
        <TextField
          label={t('label.code')}
          hideLabel
          width="short"
          data-testid="item-warning-code-input"
          errorTestId="item-warning-code-error"
          disabled={saving()}
          value={draft().code}
          error={errorOn('code')}
          onInput={e => update({ code: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('configure.item-warnings.text')} required>
        <TextArea
          label={t('configure.item-warnings.text')}
          hideLabel
          required
          rows={3}
          width="full"
          data-testid="item-warning-text-input"
          errorTestId="item-warning-text-error"
          disabled={saving()}
          value={draft().warningText}
          error={errorOn('warningText')}
          onInput={e => update({ warningText: e.currentTarget.value })}
        />
      </FieldRow>
    </RecordEditDialog>
  );
};
