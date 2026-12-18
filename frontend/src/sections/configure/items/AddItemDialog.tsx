import { createResource, createSignal } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextField } from '@/ui/elements/inputs/TextField';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { Select } from '@/ui/elements/selectors/Select';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import { CentralItemUnits, InsertCentralItem } from './items.generated';
import {
  addItemInput,
  canAddItem,
  insertItemOutcome,
  ITEM_TYPE_LABEL,
  ITEM_TYPES,
  newAddItemDraft,
  unitOptions,
  type AddItemDraft,
  type ItemField,
} from './itemEditor';

/*
 * Add item: the few fields an item needs to exist (code, name, unit, type,
 * default pack size). Saved when the user confirms; the item's page then
 * opens, where everything else is set. A rule the server names shows its
 * message beside the field it concerns.
 */
export const AddItemDialog = (props: {
  storeId: string;
  onClose: () => void;
  /** Called with the new item's id. */
  onSaved: (id: string) => void;
}) => {
  const [draft, setDraft] = createSignal<AddItemDraft>(
    newAddItemDraft(generateUUID())
  );
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: ItemField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: ItemField | 'form') =>
    error()?.field === field ? error()?.message : undefined;
  const update = (patch: Partial<AddItemDraft>) => {
    setDraft({ ...draft(), ...patch });
    const field = error()?.field;
    if (field && field !== 'form' && field in patch) setError(undefined);
  };

  // Fetched when the dialog opens: read non-suspending (an open dialog).
  const [unitsData] = createResource(
    () => props.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralItemUnits, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.unit.units.nodes
        : undefined;
    }
  );
  const units = () => unitOptions(gated(unitsData) ?? []);

  const save = async () => {
    if (saving() || !canAddItem(draft())) return;
    setSaving(true);
    setError(undefined);
    const outcome = insertItemOutcome(
      await graphqlFetch(InsertCentralItem, {
        storeId: props.storeId,
        input: addItemInput(draft()),
      })
    );
    setSaving(false);
    switch (outcome.kind) {
      case 'saved':
        props.onSaved(draft().id);
        return;
      case 'rejected':
        setError({ field: outcome.field, message: t(outcome.messageKey) });
        return;
      case 'rejected-unknown':
        setError({
          field: 'form',
          message: `${t('configure.items.error-saving')} ${outcome.description}`,
        });
        return;
      case 'failed':
        return;
    }
  };

  return (
    <RecordEditDialog
      title={t('configure.items.add-title')}
      testId="item-add-modal"
      saving={saving()}
      canSave={canAddItem(draft())}
      error={errorOn('form')}
      errorTestId="item-add-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('label.code')} required>
        <TextField
          label={t('label.code')}
          hideLabel
          required
          width="short"
          data-testid="item-code-input"
          errorTestId="item-code-error"
          disabled={saving()}
          value={draft().code}
          error={errorOn('code')}
          onInput={e => update({ code: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.name')} required>
        <TextField
          label={t('label.name')}
          hideLabel
          required
          width="full"
          data-testid="item-name-input"
          errorTestId="item-name-error"
          disabled={saving()}
          value={draft().name}
          error={errorOn('name')}
          onInput={e => update({ name: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.unit')}>
        <Select
          label={t('label.unit')}
          hideLabel
          testId="item-unit-select"
          disabled={saving()}
          value={draft().unitId ?? ''}
          options={[
            { value: '', label: t('configure.items.no-unit') },
            ...units().map(unit => ({ value: unit.id, label: unit.name })),
          ]}
          error={errorOn('unitId')}
          onValueChange={value => update({ unitId: value || null })}
        />
      </FieldRow>
      <FieldRow label={t('label.type')}>
        <Select
          label={t('label.type')}
          hideLabel
          testId="item-type-select"
          disabled={saving()}
          value={draft().type}
          options={ITEM_TYPES.map(type => ({
            value: type,
            label: t(ITEM_TYPE_LABEL[type]),
          }))}
          helperText={t('configure.items.type-fixed')}
          error={errorOn('type')}
          onValueChange={value =>
            update({
              type: ITEM_TYPES.find(type => type === value) ?? 'STOCK',
            })
          }
        />
      </FieldRow>
      <FieldRow label={t('label.default-pack-size')} required>
        <NumberField
          label={t('label.default-pack-size')}
          hideLabel
          required
          data-testid="item-pack-size-input"
          errorTestId="item-pack-size-error"
          disabled={saving()}
          decimalLimit={10}
          value={draft().defaultPackSize}
          error={errorOn('defaultPackSize')}
          onChange={defaultPackSize => update({ defaultPackSize })}
        />
      </FieldRow>
    </RecordEditDialog>
  );
};
