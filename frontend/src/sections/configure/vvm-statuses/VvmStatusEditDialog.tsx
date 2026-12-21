import { createSignal, Show, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { Checkbox } from '@/ui/elements/inputs/Checkbox';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { TextField } from '@/ui/elements/inputs/TextField';
import { Select } from '@/ui/elements/selectors/Select';
import { Text } from '@/ui/elements/typography/Text';
import { Stack } from '@/ui/layout/Stack/Stack';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import { ActiveToggle } from '../shared/ActiveStatus';
import type { SaveOutcome } from '../shared/saveOutcome';
import { REASON_TYPE_LABEL_KEYS } from '../reasons/reasonEditor';
import {
  InsertCentralVvmStatus,
  UpdateCentralVvmStatus,
} from './vvmStatuses.generated';
import {
  canSaveVvmStatus,
  draftFromVvmStatus,
  insertInput,
  insertVvmStatusOutcome,
  newVvmStatusDraft,
  offeredReasons,
  updateInput,
  updateVvmStatusOutcome,
  type VvmReason,
  type VvmStatus,
  type VvmStatusDraft,
  type VvmStatusField,
} from './vvmStatusEditor';

/*
 * Add a VVM status, or change one: its description and code, its priority
 * (the order stock is picked in), whether stock at it must not be issued, the
 * reason recorded when stock reaches it, and whether it is active (a status
 * is never deleted). Saved when the user confirms; a rule the server names
 * shows its message beside the field it concerns.
 */
export const VvmStatusEditDialog = (props: {
  storeId: string;
  /** The status being changed; absent to add one. */
  status?: VvmStatus;
  /** Where a new status goes in priority (after the last). */
  nextPriority: number;
  /** Every reason (from the reasons list), to link one. */
  reasons: readonly VvmReason[];
  onClose: () => void;
  onSaved: () => void;
}) => {
  // Seeded once: the owner mounts this only while open, so a rejected save
  // keeps what the user entered.
  const [draft, setDraft] = createSignal<VvmStatusDraft>(
    untrack(() =>
      props.status
        ? draftFromVvmStatus(props.status)
        : newVvmStatusDraft(generateUUID(), props.nextPriority)
    )
  );
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: VvmStatusField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: VvmStatusField | 'form') =>
    error()?.field === field ? error()?.message : undefined;
  const changed = (patch: Partial<VvmStatusDraft>, field?: VvmStatusField) => {
    setDraft({ ...draft(), ...patch });
    // Changing the field a message is about clears it.
    if (field && error()?.field === field) setError(undefined);
  };

  // Linked-to-now stays offered even if inactive: read once, at open.
  const linkedAtOpen = untrack(() => props.status?.reasonId ?? null);
  const reasonOptions = () =>
    offeredReasons(props.reasons, linkedAtOpen).map(reason => ({
      value: reason.id,
      label: reason.reason,
      description: t(REASON_TYPE_LABEL_KEYS[reason.type]),
    }));

  const show = (outcome: SaveOutcome<VvmStatusField>) => {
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
          message: `${t('configure.vvm-statuses.error-saving')} ${outcome.description}`,
        });
        return;
      case 'failed':
        return;
    }
  };

  const save = async () => {
    if (saving() || !canSaveVvmStatus(draft())) return;
    setSaving(true);
    setError(undefined);
    const status = props.status;
    const outcome = status
      ? updateVvmStatusOutcome(
          await graphqlFetch(UpdateCentralVvmStatus, {
            storeId: props.storeId,
            input: updateInput(status, draft()),
          })
        )
      : insertVvmStatusOutcome(
          await graphqlFetch(InsertCentralVvmStatus, {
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
        props.status ? t('label.edit-vvm-status') : t('label.new-vvm-status')
      }
      testId="vvm-status-edit-modal"
      saving={saving()}
      canSave={canSaveVvmStatus(draft())}
      error={errorOn('form')}
      errorTestId="vvm-status-save-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('label.description')} required>
        <TextField
          label={t('label.description')}
          hideLabel
          required
          width="full"
          data-testid="vvm-status-description-input"
          errorTestId="vvm-status-description-error"
          disabled={saving()}
          value={draft().description}
          error={errorOn('description')}
          onInput={e =>
            changed({ description: e.currentTarget.value }, 'description')
          }
        />
      </FieldRow>
      <FieldRow label={t('label.code')} required>
        <TextField
          label={t('label.code')}
          hideLabel
          required
          width="short"
          data-testid="vvm-status-code-input"
          errorTestId="vvm-status-code-error"
          disabled={saving()}
          value={draft().code}
          error={errorOn('code')}
          onInput={e => changed({ code: e.currentTarget.value }, 'code')}
        />
      </FieldRow>
      <FieldRow label={t('configure.vvm-statuses.priority')} required>
        <NumberField
          label={t('configure.vvm-statuses.priority')}
          hideLabel
          width="short"
          data-testid="vvm-status-priority-input"
          disabled={saving()}
          value={draft().priority}
          helperText={t('configure.vvm-statuses.priority-help')}
          error={errorOn('priority')}
          onChange={priority => changed({ priority }, 'priority')}
        />
      </FieldRow>
      <FieldRow label={t('label.reason')}>
        <Select
          label={t('label.reason')}
          hideLabel
          width="full"
          clearable
          placeholder={t('label.none')}
          testId="vvm-status-reason-select"
          disabled={saving()}
          options={reasonOptions()}
          value={draft().reasonId ?? undefined}
          helperText={t('configure.vvm-statuses.reason-help')}
          error={errorOn('reason')}
          onValueChange={reasonId => changed({ reasonId }, 'reason')}
          onClear={() => changed({ reasonId: null }, 'reason')}
        />
      </FieldRow>
      <Stack gap="sm">
        <Checkbox
          label={t('configure.vvm-statuses.unusable')}
          testId="vvm-status-unusable-checkbox"
          disabled={saving()}
          checked={draft().unusable}
          onChange={unusable => changed({ unusable })}
        />
        <Text variant="bodySmall">
          {t('configure.vvm-statuses.unusable-help')}
        </Text>
      </Stack>
      <Show when={props.status}>
        <ActiveToggle
          testId="vvm-status-active-toggle"
          disabled={saving()}
          checked={draft().isActive}
          onChange={isActive => changed({ isActive })}
          help={t('configure.vvm-statuses.inactive-help')}
        />
      </Show>
    </RecordEditDialog>
  );
};
