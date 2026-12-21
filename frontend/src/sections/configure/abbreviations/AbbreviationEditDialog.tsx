import { createSignal, Show, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { Button } from '@/ui/elements/buttons/Button';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextField } from '@/ui/elements/inputs/TextField';
import { TrashIcon } from '@/ui/icons';
import { HStack } from '@/ui/layout/Stack/HStack';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import { DeleteRecordDialog } from '../shared/DeleteRecordDialog';
import type { SaveOutcome } from '../shared/saveOutcome';
import {
  DeleteCentralAbbreviation,
  InsertCentralAbbreviation,
  UpdateCentralAbbreviation,
} from './abbreviations.generated';
import {
  canSaveAbbreviation,
  deleteAbbreviationOutcome,
  draftFromAbbreviation,
  insertAbbreviationOutcome,
  insertInput,
  newAbbreviationDraft,
  updateAbbreviationOutcome,
  updateInput,
  type Abbreviation,
  type AbbreviationDraft,
  type AbbreviationField,
} from './abbreviationEditor';

/*
 * Add an abbreviation, or change one: what is typed and what it expands to.
 * Saved when the user confirms; a rule the server names shows its message
 * beside the field it concerns. Changing one also offers Delete, which hands
 * over to the confirmation (AbbreviationDeleteDialog).
 */
export const AbbreviationEditDialog = (props: {
  storeId: string;
  /** The abbreviation being changed; absent to add one. */
  abbreviation?: Abbreviation;
  onClose: () => void;
  onSaved: () => void;
  /** Close this and ask to delete the abbreviation being changed. */
  onDelete: () => void;
}) => {
  // Seeded once: the owner mounts this only while open, so a rejected save
  // keeps what the user entered.
  const [draft, setDraft] = createSignal<AbbreviationDraft>(
    untrack(() =>
      props.abbreviation
        ? draftFromAbbreviation(props.abbreviation)
        : newAbbreviationDraft(generateUUID())
    )
  );
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: AbbreviationField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: AbbreviationField | 'form') =>
    error()?.field === field ? error()?.message : undefined;
  const update = (patch: Partial<AbbreviationDraft>) => {
    setDraft({ ...draft(), ...patch });
    // Changing the field a message is about clears it.
    const field = error()?.field;
    if (field && field !== 'form' && field in patch) setError(undefined);
  };

  const show = (outcome: SaveOutcome<AbbreviationField>) => {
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
          message: `${t('configure.abbreviations.error-saving')} ${outcome.description}`,
        });
        return;
      case 'failed':
        // Already shown by the global modal; what was entered stays.
        return;
    }
  };

  const save = async () => {
    if (saving() || !canSaveAbbreviation(draft())) return;
    setSaving(true);
    setError(undefined);
    const abbreviation = props.abbreviation;
    const outcome = abbreviation
      ? updateAbbreviationOutcome(
          await graphqlFetch(UpdateCentralAbbreviation, {
            storeId: props.storeId,
            input: updateInput(abbreviation, draft()),
          })
        )
      : insertAbbreviationOutcome(
          await graphqlFetch(InsertCentralAbbreviation, {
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
        props.abbreviation
          ? t('configure.abbreviations.edit')
          : t('configure.abbreviations.add')
      }
      testId="abbreviation-edit-modal"
      saving={saving()}
      canSave={canSaveAbbreviation(draft())}
      error={errorOn('form')}
      errorTestId="abbreviation-save-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('label.abbreviation')} required>
        <TextField
          label={t('label.abbreviation')}
          hideLabel
          required
          width="short"
          data-testid="abbreviation-text-input"
          errorTestId="abbreviation-text-error"
          disabled={saving()}
          value={draft().text}
          error={errorOn('text')}
          onInput={e => update({ text: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('configure.abbreviations.expansion')} required>
        <TextField
          label={t('configure.abbreviations.expansion')}
          hideLabel
          required
          width="full"
          data-testid="abbreviation-expansion-input"
          errorTestId="abbreviation-expansion-error"
          disabled={saving()}
          value={draft().expansion}
          error={errorOn('expansion')}
          onInput={e => update({ expansion: e.currentTarget.value })}
        />
      </FieldRow>
      <Show when={props.abbreviation}>
        <HStack>
          <Button
            variant="secondary"
            icon={<TrashIcon />}
            data-testid="abbreviation-delete-button"
            disabled={saving()}
            onClick={() => props.onDelete()}
          >
            {t('configure.abbreviations.delete')}
          </Button>
        </HStack>
      </Show>
    </RecordEditDialog>
  );
};

/*
 * "Delete this abbreviation?" — opened in place of the edit dialog. Closes on
 * success (the list refreshing is the confirmation); a refusal shows in its
 * banner.
 */
export const AbbreviationDeleteDialog = (props: {
  storeId: string;
  abbreviation: Abbreviation;
  onClose: () => void;
  onDeleted: () => void;
}) => {
  const [deleting, setDeleting] = createSignal(false);
  const [error, setError] = createSignal<string | undefined>();

  const confirm = async () => {
    if (deleting()) return;
    setDeleting(true);
    const outcome = deleteAbbreviationOutcome(
      await graphqlFetch(DeleteCentralAbbreviation, {
        storeId: props.storeId,
        id: props.abbreviation.id,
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
          `${t('configure.abbreviations.error-deleting')} ${outcome.description}`
        );
        return;
      case 'failed':
        return;
    }
  };

  return (
    <DeleteRecordDialog
      message={t('configure.abbreviations.delete-confirm', {
        text: props.abbreviation.text,
      })}
      deleting={deleting()}
      error={error()}
      errorTestId="abbreviation-delete-error"
      onConfirm={() => void confirm()}
      onClose={props.onClose}
    />
  );
};
