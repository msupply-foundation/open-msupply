import { createMemo, createSignal } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import type { SaveOutcome } from '../shared/saveOutcome';
import { InsertCentralStore } from './storeRecords.generated';
import {
  canSaveStore,
  insertInput,
  insertStoreOutcome,
  newStoreDraft,
  supplyingStoreChoices,
  type CentralStore,
  type StoreDraft,
  type StoreField,
} from './storeEditor';
import { createSites, StoreFields } from './StoreFields';

/*
 * Add a store: its name, code, site, mode and (optionally) the store that
 * supplies it. Nothing is copied from the store the admin is signed in to.
 * Saved when the user confirms; the owner then opens the new store's page.
 */
export const AddStoreDialog = (props: {
  storeId: string;
  /** Every store, for the supplying-store picker. */
  stores: CentralStore[];
  onClose: () => void;
  onSaved: (id: string) => void;
}) => {
  // The new store's id, fixed for the dialog's life: a retry after a
  // rejection sends the same one.
  const id = generateUUID();
  const sites = createSites();
  const [draft, setDraft] = createSignal<StoreDraft>(newStoreDraft());
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: StoreField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: StoreField | 'form') =>
    error()?.field === field ? error()?.message : undefined;
  const update = (patch: Partial<StoreDraft>) => {
    setDraft({ ...draft(), ...patch });
    // Changing the field a message is about clears it.
    const field = error()?.field;
    if (field && field !== 'form' && field in patch) setError(undefined);
  };

  // Memos, so typing in another field doesn't hand the picker a new list.
  const chosenSupplier = createMemo(() => draft().supplyingStoreId);
  const supplyingStores = createMemo(() =>
    supplyingStoreChoices(props.stores, undefined, chosenSupplier())
  );

  const show = (outcome: SaveOutcome<StoreField>) => {
    switch (outcome.kind) {
      case 'saved':
        props.onSaved(id);
        return;
      case 'rejected':
        setError({ field: outcome.field, message: t(outcome.messageKey) });
        return;
      case 'rejected-unknown':
        setError({
          field: 'form',
          message: `${t('configure.store-records.save-error')} ${outcome.description}`,
        });
        return;
      case 'failed':
        // Already shown by the global modal; what was entered stays.
        return;
    }
  };

  const save = async () => {
    if (saving() || !canSaveStore(draft())) return;
    setSaving(true);
    setError(undefined);
    const outcome = insertStoreOutcome(
      await graphqlFetch(InsertCentralStore, {
        storeId: props.storeId,
        input: insertInput(id, draft()),
      })
    );
    setSaving(false);
    show(outcome);
  };

  return (
    <RecordEditDialog
      title={t('configure.store-records.add-store')}
      testId="store-add-modal"
      saving={saving()}
      canSave={canSaveStore(draft())}
      error={errorOn('form')}
      errorTestId="store-save-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <StoreFields
        draft={draft()}
        update={update}
        errorOn={errorOn}
        sites={sites()}
        supplyingStores={supplyingStores()}
        disabled={saving()}
      />
    </RecordEditDialog>
  );
};
