import { createSignal, For, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { Checkbox } from '@/ui/elements/inputs/Checkbox';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextField } from '@/ui/elements/inputs/TextField';
import { HStack } from '@/ui/layout/Stack/HStack';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import type { SaveOutcome } from '../shared/saveOutcome';
import { InsertCentralName } from './customersSuppliers.generated';
import {
  canSaveNewName,
  insertInput,
  insertNameOutcome,
  NAME_ROLES,
  newNameDraft,
  ROLE_LABEL_KEYS,
  withRole,
  type NameField,
  type NewNameDraft,
  type RoleFilter,
} from './nameEditor';

/*
 * Add a customer or supplier: only what the record needs to exist — its name,
 * code and roles (the role the list was filtered to is ticked already). Saved
 * when the user confirms; the new record then opens, where everything else is
 * filled in.
 */
export const AddNameDialog = (props: {
  storeId: string;
  /** The list's Show filter: its role starts ticked. */
  role: RoleFilter;
  onClose: () => void;
  /** Saved: the new name's id. */
  onAdded: (id: string) => void;
}) => {
  // Seeded once: the owner mounts this only while open.
  const [draft, setDraft] = createSignal<NewNameDraft>(
    untrack(() => newNameDraft(generateUUID(), props.role))
  );
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: NameField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: NameField | 'form') => {
    const shown = error();
    if (!shown) return undefined;
    // Name and code are the only fields here: a rule about another field is
    // about the whole record as far as this dialog goes.
    const placed =
      shown.field === 'name' || shown.field === 'code' ? shown.field : 'form';
    return placed === field ? shown.message : undefined;
  };
  const update = (patch: Partial<NewNameDraft>) => {
    setDraft({ ...draft(), ...patch });
    const field = error()?.field;
    if (field && field !== 'form' && field in patch) setError(undefined);
  };

  const show = (outcome: SaveOutcome<NameField>) => {
    switch (outcome.kind) {
      case 'saved':
        props.onAdded(draft().id);
        return;
      case 'rejected':
        setError({ field: outcome.field, message: t(outcome.messageKey) });
        return;
      case 'rejected-unknown':
        setError({
          field: 'form',
          message: `${t('configure.customers-suppliers.error.save')} ${outcome.description}`,
        });
        return;
      case 'failed':
        return;
    }
  };

  const save = async () => {
    if (saving() || !canSaveNewName(draft())) return;
    setSaving(true);
    setError(undefined);
    const outcome = insertNameOutcome(
      await graphqlFetch(InsertCentralName, {
        storeId: props.storeId,
        input: insertInput(draft()),
      })
    );
    setSaving(false);
    show(outcome);
  };

  return (
    <RecordEditDialog
      title={t('configure.customers-suppliers.add')}
      testId="name-add-modal"
      saving={saving()}
      canSave={canSaveNewName(draft())}
      error={errorOn('form')}
      errorTestId="name-add-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('label.name')} required>
        <TextField
          label={t('label.name')}
          hideLabel
          required
          width="full"
          data-testid="name-add-name-input"
          errorTestId="name-add-name-error"
          disabled={saving()}
          value={draft().name}
          error={errorOn('name')}
          onInput={e => update({ name: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.code')} required>
        <TextField
          label={t('label.code')}
          hideLabel
          required
          width="short"
          data-testid="name-add-code-input"
          errorTestId="name-add-code-error"
          disabled={saving()}
          value={draft().code}
          error={errorOn('code')}
          onInput={e => update({ code: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('configure.customers-suppliers.roles')}>
        <HStack gap="md" wrap>
          <For each={NAME_ROLES}>
            {role => (
              <Checkbox
                label={t(ROLE_LABEL_KEYS[role])}
                testId={`name-add-role-${role}`}
                disabled={saving()}
                checked={draft().roles.includes(role)}
                onChange={on =>
                  update({ roles: withRole(draft().roles, role, on) })
                }
              />
            )}
          </For>
        </HStack>
      </FieldRow>
    </RecordEditDialog>
  );
};
