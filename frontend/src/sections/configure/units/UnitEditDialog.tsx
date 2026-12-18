import { createSignal, Show, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextField } from '@/ui/elements/inputs/TextField';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import { ActiveToggle } from '../shared/ActiveStatus';
import type { SaveOutcome } from '../shared/saveOutcome';
import { InsertCentralUnit, UpdateCentralUnit } from './units.generated';
import {
  canSaveUnit,
  draftFromUnit,
  insertInput,
  insertUnitOutcome,
  newUnitDraft,
  updateInput,
  updateUnitOutcome,
  type Unit,
  type UnitDraft,
  type UnitField,
} from './unitEditor';

/*
 * Add a unit, or change one: its name, description, order, and whether it is
 * active (a unit is never deleted). Saved when the user confirms; a rule the
 * server names shows its message beside the field it concerns.
 */
export const UnitEditDialog = (props: {
  storeId: string;
  /** The unit being changed; absent to add one. */
  unit?: Unit;
  /** Where a new unit goes in the order (after the last). */
  nextIndex: number;
  onClose: () => void;
  onSaved: () => void;
}) => {
  // Seeded once: the owner mounts this only while open, so a rejected save
  // keeps what the user entered.
  const [draft, setDraft] = createSignal<UnitDraft>(
    untrack(() =>
      props.unit
        ? draftFromUnit(props.unit)
        : newUnitDraft(generateUUID(), props.nextIndex)
    )
  );
  const [saving, setSaving] = createSignal(false);
  // The message showing, and where: beside a field, or the banner ('form').
  const [error, setError] = createSignal<
    { field: UnitField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: UnitField | 'form') =>
    error()?.field === field ? error()?.message : undefined;
  const update = (patch: Partial<UnitDraft>) => {
    setDraft({ ...draft(), ...patch });
    // Changing the field a message is about clears it.
    const field = error()?.field;
    if (field && field !== 'form' && field in patch) setError(undefined);
  };

  const show = (outcome: SaveOutcome<UnitField>) => {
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
          message: `${t('messages.error-saving-unit')} ${outcome.description}`,
        });
        return;
      case 'failed':
        // Already shown by the global modal; what was entered stays.
        return;
    }
  };

  const save = async () => {
    if (saving() || !canSaveUnit(draft())) return;
    setSaving(true);
    setError(undefined);
    const unit = props.unit;
    const outcome = unit
      ? updateUnitOutcome(
          await graphqlFetch(UpdateCentralUnit, {
            storeId: props.storeId,
            input: updateInput(unit, draft()),
          })
        )
      : insertUnitOutcome(
          await graphqlFetch(InsertCentralUnit, {
            storeId: props.storeId,
            input: insertInput(draft()),
          })
        );
    setSaving(false);
    show(outcome);
  };

  return (
    <RecordEditDialog
      title={props.unit ? t('title.edit-unit') : t('title.add-unit')}
      testId="unit-edit-modal"
      saving={saving()}
      canSave={canSaveUnit(draft())}
      error={errorOn('form')}
      errorTestId="unit-save-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('label.name')} required>
        <TextField
          label={t('label.name')}
          hideLabel
          required
          width="full"
          data-testid="unit-name-input"
          errorTestId="unit-name-error"
          disabled={saving()}
          value={draft().name}
          error={errorOn('name')}
          onInput={e => update({ name: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.description')}>
        <TextField
          label={t('label.description')}
          hideLabel
          width="full"
          data-testid="unit-description-input"
          disabled={saving()}
          value={draft().description ?? ''}
          error={errorOn('description')}
          onInput={e => update({ description: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.order')}>
        <NumberField
          label={t('label.order')}
          hideLabel
          data-testid="unit-index-input"
          disabled={saving()}
          value={draft().index}
          error={errorOn('index')}
          onChange={index => update({ index: index ?? 0 })}
        />
      </FieldRow>
      <Show when={props.unit}>
        <ActiveToggle
          testId="unit-active-toggle"
          disabled={saving()}
          checked={draft().isActive}
          onChange={isActive => update({ isActive })}
          help={t('messages.unit-inactive-help')}
        />
      </Show>
    </RecordEditDialog>
  );
};
