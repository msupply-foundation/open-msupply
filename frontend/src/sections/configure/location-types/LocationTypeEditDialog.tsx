import { createSignal, Show, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { Button } from '@/ui/elements/buttons/Button';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextField } from '@/ui/elements/inputs/TextField';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { TrashIcon } from '@/ui/icons';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import type { SaveOutcome } from '../shared/saveOutcome';
import {
  InsertCentralLocationType,
  UpdateCentralLocationType,
} from './locationTypes.generated';
import {
  canSaveLocationType,
  draftFromLocationType,
  insertInput,
  insertLocationTypeOutcome,
  maxBelowMin,
  newLocationTypeDraft,
  updateInput,
  updateLocationTypeOutcome,
  type LocationType,
  type LocationTypeDraft,
  type LocationTypeField,
} from './locationTypeEditor';

/*
 * Add a location type, or change one: its code, name and the temperature
 * range it keeps. Saved when the user confirms; a rule the server names shows
 * its message beside the field it concerns. An existing one offers Delete,
 * which the list confirms in its own dialog.
 */
export const LocationTypeEditDialog = (props: {
  storeId: string;
  /** The location type being changed; absent to add one. */
  locationType?: LocationType;
  onClose: () => void;
  onSaved: () => void;
  /** Asks to delete the location type being changed. */
  onDelete: (locationType: LocationType) => void;
}) => {
  // Seeded once: the owner mounts this only while open, so a rejected save
  // keeps what the user entered.
  const [draft, setDraft] = createSignal<LocationTypeDraft>(
    untrack(() =>
      props.locationType
        ? draftFromLocationType(props.locationType)
        : newLocationTypeDraft(generateUUID())
    )
  );
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: LocationTypeField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: LocationTypeField | 'form') =>
    error()?.field === field ? error()?.message : undefined;
  const update = (patch: Partial<LocationTypeDraft>) => {
    setDraft({ ...draft(), ...patch });
    // Changing the field a message is about clears it.
    const field = error()?.field;
    if (field && field !== 'form' && field in patch) setError(undefined);
  };
  // The range check runs as the user types; the server's own answer, if any,
  // shows in the same place.
  const maxError = () =>
    maxBelowMin(draft())
      ? t('configure.location-types.max-below-min')
      : errorOn('maxTemperature');

  const show = (outcome: SaveOutcome<LocationTypeField>) => {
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
          message: `${t('configure.location-types.error-saving')} ${outcome.description}`,
        });
        return;
      case 'failed':
        return;
    }
  };

  const save = async () => {
    if (saving() || !canSaveLocationType(draft())) return;
    setSaving(true);
    setError(undefined);
    const locationType = props.locationType;
    const outcome = locationType
      ? updateLocationTypeOutcome(
          await graphqlFetch(UpdateCentralLocationType, {
            storeId: props.storeId,
            input: updateInput(locationType, draft()),
          })
        )
      : insertLocationTypeOutcome(
          await graphqlFetch(InsertCentralLocationType, {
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
        props.locationType
          ? t('configure.location-types.edit-title')
          : t('configure.location-types.add')
      }
      testId="location-type-edit-modal"
      saving={saving()}
      canSave={canSaveLocationType(draft())}
      error={errorOn('form')}
      errorTestId="location-type-save-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('label.code')} required>
        <TextField
          label={t('label.code')}
          hideLabel
          required
          width="short"
          data-testid="location-type-code-input"
          errorTestId="location-type-code-error"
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
          data-testid="location-type-name-input"
          errorTestId="location-type-name-error"
          disabled={saving()}
          value={draft().name}
          error={errorOn('name')}
          onInput={e => update({ name: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('configure.location-types.min-temperature')} required>
        <NumberField
          label={t('configure.location-types.min-temperature')}
          hideLabel
          width="short"
          allowNegative
          decimalLimit={1}
          data-testid="location-type-min-input"
          disabled={saving()}
          value={draft().minTemperature}
          error={errorOn('minTemperature')}
          onChange={minTemperature => update({ minTemperature })}
        />
      </FieldRow>
      <FieldRow label={t('configure.location-types.max-temperature')} required>
        <NumberField
          label={t('configure.location-types.max-temperature')}
          hideLabel
          width="short"
          allowNegative
          decimalLimit={1}
          data-testid="location-type-max-input"
          errorTestId="location-type-max-error"
          disabled={saving()}
          value={draft().maxTemperature}
          error={maxError()}
          onChange={maxTemperature => update({ maxTemperature })}
        />
      </FieldRow>
      <Show when={props.locationType}>
        {locationType => (
          <div>
            <Button
              variant="secondary"
              icon={<TrashIcon />}
              data-testid="location-type-delete-button"
              disabled={saving()}
              onClick={() => props.onDelete(locationType())}
            >
              {t('configure.location-types.delete')}
            </Button>
          </div>
        )}
      </Show>
    </RecordEditDialog>
  );
};
