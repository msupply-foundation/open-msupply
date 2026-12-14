import { createSignal, Show, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { Button } from '@/ui/elements/buttons/Button';
import { DateField } from '@/ui/elements/inputs/DateField';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { TextField } from '@/ui/elements/inputs/TextField';
import { TrashIcon } from '@/ui/icons';
import { HStack } from '@/ui/layout/Stack/HStack';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import { DeleteRecordDialog } from '../shared/DeleteRecordDialog';
import type { SaveOutcome } from '../shared/saveOutcome';
import {
  DeleteCentralDiagnosis,
  InsertCentralDiagnosis,
  UpdateCentralDiagnosis,
} from './diagnoses.generated';
import {
  canSaveDiagnosis,
  deleteDiagnosisOutcome,
  draftFromDiagnosis,
  insertDiagnosisOutcome,
  insertInput,
  newDiagnosisDraft,
  updateDiagnosisOutcome,
  updateInput,
  type Diagnosis,
  type DiagnosisDraft,
  type DiagnosisField,
} from './diagnosisEditor';

/*
 * Add a diagnosis, or change one: its code, description, notes and the date
 * it is chosen until (a date that has passed ends it). Saved when the user
 * confirms; a rule the server names shows its message beside the field it
 * concerns. Changing one also offers Delete, which hands over to the
 * confirmation (DiagnosisDeleteDialog).
 */
export const DiagnosisEditDialog = (props: {
  storeId: string;
  /** The diagnosis being changed; absent to add one. */
  diagnosis?: Diagnosis;
  onClose: () => void;
  onSaved: () => void;
  /** Close this and ask to delete the diagnosis being changed. */
  onDelete: () => void;
}) => {
  // Seeded once: the owner mounts this only while open, so a rejected save
  // keeps what the user entered.
  const [draft, setDraft] = createSignal<DiagnosisDraft>(
    untrack(() =>
      props.diagnosis
        ? draftFromDiagnosis(props.diagnosis)
        : newDiagnosisDraft(generateUUID())
    )
  );
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: DiagnosisField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: DiagnosisField | 'form') =>
    error()?.field === field ? error()?.message : undefined;
  const update = (patch: Partial<DiagnosisDraft>) => {
    setDraft({ ...draft(), ...patch });
    // Changing the field a message is about clears it.
    const field = error()?.field;
    if (field && field !== 'form' && field in patch) setError(undefined);
  };

  const show = (outcome: SaveOutcome<DiagnosisField>) => {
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
          message: `${t('configure.diagnoses.error-saving')} ${outcome.description}`,
        });
        return;
      case 'failed':
        // Already shown by the global modal; what was entered stays.
        return;
    }
  };

  const save = async () => {
    if (saving() || !canSaveDiagnosis(draft())) return;
    setSaving(true);
    setError(undefined);
    const diagnosis = props.diagnosis;
    const outcome = diagnosis
      ? updateDiagnosisOutcome(
          await graphqlFetch(UpdateCentralDiagnosis, {
            storeId: props.storeId,
            input: updateInput(diagnosis, draft()),
          })
        )
      : insertDiagnosisOutcome(
          await graphqlFetch(InsertCentralDiagnosis, {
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
        props.diagnosis
          ? t('configure.diagnoses.edit')
          : t('configure.diagnoses.add')
      }
      testId="diagnosis-edit-modal"
      saving={saving()}
      canSave={canSaveDiagnosis(draft())}
      error={errorOn('form')}
      errorTestId="diagnosis-save-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('label.code')} required>
        <TextField
          label={t('label.code')}
          hideLabel
          required
          width="short"
          data-testid="diagnosis-code-input"
          errorTestId="diagnosis-code-error"
          disabled={saving()}
          value={draft().code}
          error={errorOn('code')}
          onInput={e => update({ code: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.description')} required>
        <TextField
          label={t('label.description')}
          hideLabel
          required
          width="full"
          data-testid="diagnosis-description-input"
          errorTestId="diagnosis-description-error"
          disabled={saving()}
          value={draft().description}
          error={errorOn('description')}
          onInput={e => update({ description: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.notes')}>
        <TextArea
          label={t('label.notes')}
          hideLabel
          rows={3}
          width="full"
          data-testid="diagnosis-notes-input"
          disabled={saving()}
          value={draft().notes}
          error={errorOn('notes')}
          onInput={e => update({ notes: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.valid-until')}>
        <DateField
          label={t('label.valid-until')}
          hideLabel
          width="short"
          testId="diagnosis-valid-till-input"
          disabled={saving()}
          value={draft().validTill}
          error={errorOn('validTill')}
          helperText={t('configure.diagnoses.valid-until-help')}
          onChange={validTill => update({ validTill })}
        />
      </FieldRow>
      <Show when={props.diagnosis}>
        <HStack>
          <Button
            variant="secondary"
            icon={<TrashIcon />}
            data-testid="diagnosis-delete-button"
            disabled={saving()}
            onClick={() => props.onDelete()}
          >
            {t('configure.diagnoses.delete')}
          </Button>
        </HStack>
      </Show>
    </RecordEditDialog>
  );
};

/*
 * "Delete this diagnosis?" — opened in place of the edit dialog. Closes on
 * success (the list refreshing is the confirmation). A diagnosis a
 * prescription names can't be deleted: the banner says to set its valid-until
 * date instead.
 */
export const DiagnosisDeleteDialog = (props: {
  storeId: string;
  diagnosis: Diagnosis;
  onClose: () => void;
  onDeleted: () => void;
}) => {
  const [deleting, setDeleting] = createSignal(false);
  const [error, setError] = createSignal<string | undefined>();

  const confirm = async () => {
    if (deleting()) return;
    setDeleting(true);
    const outcome = deleteDiagnosisOutcome(
      await graphqlFetch(DeleteCentralDiagnosis, {
        storeId: props.storeId,
        id: props.diagnosis.id,
      })
    );
    setDeleting(false);
    switch (outcome.kind) {
      case 'saved':
        props.onDeleted();
        return;
      case 'rejected':
        setError(t(outcome.messageKey));
        return;
      case 'rejected-unknown':
        setError(
          `${t('configure.diagnoses.error-deleting')} ${outcome.description}`
        );
        return;
      case 'failed':
        return;
    }
  };

  return (
    <DeleteRecordDialog
      message={t('configure.diagnoses.delete-confirm', {
        code: props.diagnosis.code,
        description: props.diagnosis.description,
      })}
      deleting={deleting()}
      error={error()}
      errorTestId="diagnosis-delete-error"
      onConfirm={() => void confirm()}
      onClose={props.onClose}
    />
  );
};
