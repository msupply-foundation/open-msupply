import { createSignal } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextField } from '@/ui/elements/inputs/TextField';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import type { SaveOutcome } from '../shared/saveOutcome';
import { InsertCentralMasterList } from './masterLists.generated';
import {
  canSaveMasterList,
  insertInput,
  insertMasterListOutcome,
  newMasterListDraft,
  placeOn,
  type MasterListDraft,
  type MasterListField,
} from './masterListEditor';

/*
 * Add a master list: its name, code and description. It starts active, with
 * no items and no stores; the list's page (opened on success) adds those and
 * sets the rest. A rule the server names shows beside the field it concerns.
 */
/** The fields this dialog shows; a message about another goes in the banner. */
const ADD_FIELDS: MasterListField[] = ['name', 'code', 'description'];

export const AddMasterListDialog = (props: {
  storeId: string;
  onClose: () => void;
  /** Saved: the new list's id, to open its page. */
  onSaved: (id: string) => void;
}) => {
  const [draft, setDraft] = createSignal<MasterListDraft>(
    newMasterListDraft(generateUUID())
  );
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: MasterListField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: MasterListField | 'form') =>
    error()?.field === field ? error()?.message : undefined;
  const update = (patch: Partial<MasterListDraft>) => {
    setDraft({ ...draft(), ...patch });
    const field = error()?.field;
    if (field && field !== 'form' && field in patch) setError(undefined);
  };

  const show = (outcome: SaveOutcome<MasterListField>) => {
    switch (outcome.kind) {
      case 'saved':
        props.onSaved(draft().id);
        return;
      case 'rejected':
        setError({
          field: placeOn(outcome.field, ADD_FIELDS),
          message: t(outcome.messageKey),
        });
        return;
      case 'rejected-unknown':
        setError({
          field: 'form',
          message: `${t('configure.master-lists.error.saving')} ${outcome.description}`,
        });
        return;
      case 'failed':
        return;
    }
  };

  const save = async () => {
    if (saving() || !canSaveMasterList(draft())) return;
    setSaving(true);
    setError(undefined);
    const outcome = insertMasterListOutcome(
      await graphqlFetch(InsertCentralMasterList, {
        storeId: props.storeId,
        input: insertInput(draft()),
      })
    );
    setSaving(false);
    show(outcome);
  };

  return (
    <RecordEditDialog
      title={t('configure.master-lists.add')}
      testId="master-list-add-modal"
      saving={saving()}
      canSave={canSaveMasterList(draft())}
      error={errorOn('form')}
      errorTestId="master-list-add-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('label.name')} required>
        <TextField
          label={t('label.name')}
          hideLabel
          required
          width="full"
          data-testid="master-list-name-input"
          errorTestId="master-list-name-error"
          disabled={saving()}
          value={draft().name}
          error={errorOn('name')}
          onInput={e => update({ name: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.code')}>
        <TextField
          label={t('label.code')}
          hideLabel
          width="full"
          data-testid="master-list-code-input"
          errorTestId="master-list-code-error"
          disabled={saving()}
          value={draft().code}
          error={errorOn('code')}
          onInput={e => update({ code: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.description')}>
        <TextField
          label={t('label.description')}
          hideLabel
          width="full"
          data-testid="master-list-description-input"
          disabled={saving()}
          value={draft().description}
          error={errorOn('description')}
          onInput={e => update({ description: e.currentTarget.value })}
        />
      </FieldRow>
    </RecordEditDialog>
  );
};
