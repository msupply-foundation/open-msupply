import { createSignal, For, Show, untrack } from 'solid-js';
import { createStore } from 'solid-js/store';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { Checkbox } from '@/ui/elements/inputs/Checkbox';
import { Select } from '@/ui/elements/selectors/Select';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import { Text } from '@/ui/elements/typography/Text';
import { Property, PropertyList } from '@/ui/layout/Detail/PropertyList';
import { Stack } from '@/ui/layout/Stack/Stack';
import {
  InsertCentralItemWarningJoin,
  UpdateCentralItemWarningJoin,
} from './itemLinks.generated';
import {
  attachableWarnings,
  insertWarningOutcome,
  updateWarningOutcome,
  warningChanges,
  warningRows,
  type WarningOption,
  type WarningRow,
} from './itemLinksEditor';
import type { CentralItem } from './itemEditor';
import { CardEditActions, createCardError, ItemCard } from './ItemCard';

const WARNING_FIELDS = ['warnings'] as const;

/*
 * The warnings shown with the item, priority ones first. Edited in place:
 * attach a warning, or change whether one is a priority. A warning can't be
 * taken off an item in this pass — the server has no way to yet — and the
 * card says so rather than offering a control that would fail.
 */
export const WarningsCard = (props: {
  storeId: string;
  item: CentralItem;
  warnings: WarningOption[];
  editing: boolean;
  canEdit: boolean;
  onEdit: () => void;
  onClose: () => void;
  onSaved: () => void;
}) => (
  <ItemCard
    title={t('configure.items.warnings')}
    testId="item-warnings-card"
    canEdit={props.canEdit}
    onEdit={props.onEdit}
  >
    <Show
      when={props.editing}
      fallback={
        <Show
          when={props.item.warnings.length > 0}
          fallback={
            <Text variant="bodySmall">{t('configure.items.no-warnings')}</Text>
          }
        >
          <PropertyList>
            <For each={props.item.warnings}>
              {warning => (
                <Property label={warning.warning.code}>
                  {warning.warning.warningText}{' '}
                  <Show when={warning.priority}>
                    <StatusBadge
                      label={t('configure.items.priority-warning')}
                      tone="warning"
                    />
                  </Show>
                </Property>
              )}
            </For>
          </PropertyList>
        </Show>
      }
    >
      <WarningsEditor
        storeId={props.storeId}
        item={props.item}
        warnings={props.warnings}
        onClose={props.onClose}
        onSaved={props.onSaved}
      />
    </Show>
  </ItemCard>
);

const WarningsEditor = (props: {
  storeId: string;
  item: CentralItem;
  warnings: WarningOption[];
  onClose: () => void;
  onSaved: () => void;
}) => {
  const saved = untrack(() => props.item.warnings);
  // Editable rows: a store, written by path, so a tick never rebuilds a row.
  const [rows, setRows] = createStore<WarningRow[]>(warningRows(saved));
  const [saving, setSaving] = createSignal(false);
  const errors = createCardError(WARNING_FIELDS);
  const warningOf = (id: string) => props.warnings.find(w => w.id === id);

  const save = async () => {
    if (saving()) return;
    const { inserts, updates } = warningChanges(
      props.item.id,
      saved,
      rows,
      generateUUID
    );
    if (inserts.length === 0 && updates.length === 0) {
      props.onClose();
      return;
    }
    setSaving(true);
    errors.clear();
    let ok = true;
    for (const input of updates) {
      ok = errors.show(
        updateWarningOutcome(
          await graphqlFetch(UpdateCentralItemWarningJoin, {
            storeId: props.storeId,
            input,
          })
        )
      );
      if (!ok) break;
    }
    if (ok) {
      for (const input of inserts) {
        ok = errors.show(
          insertWarningOutcome(
            await graphqlFetch(InsertCentralItemWarningJoin, {
              storeId: props.storeId,
              input,
            })
          )
        );
        if (!ok) break;
      }
    }
    setSaving(false);
    if (ok) props.onSaved();
  };

  return (
    <>
      <Stack gap="md">
        <Text variant="bodySmall">
          {t('configure.items.warnings-cannot-remove')}
        </Text>
        <PropertyList editing>
          <For each={rows}>
            {(row, index) => (
              <Property label={warningOf(row.warningId)?.code ?? ''}>
                <Stack gap="sm">
                  <span>{warningOf(row.warningId)?.warningText ?? ''}</span>
                  <Checkbox
                    label={t('configure.items.priority-warning')}
                    testId={`item-warnings-priority-${row.warningId}`}
                    disabled={saving()}
                    checked={row.priority}
                    onChange={priority =>
                      setRows(index(), 'priority', priority)
                    }
                  />
                </Stack>
              </Property>
            )}
          </For>
        </PropertyList>
        <Select
          label={t('configure.items.add-warning')}
          testId="item-warnings-add-select"
          disabled={saving()}
          value=""
          options={attachableWarnings(props.warnings, rows).map(warning => ({
            value: warning.id,
            label: `${warning.code} · ${warning.warningText}`,
          }))}
          helperText={t('configure.items.priority-warning-help')}
          error={errors.errorOn('warnings')}
          onValueChange={warningId => {
            if (!warningId) return;
            setRows(rows.length, { warningId, priority: false });
            errors.touched(['warnings']);
          }}
        />
      </Stack>
      <CardEditActions
        testId="item-warnings"
        saving={saving()}
        canSave
        error={errors.errorOn('form')}
        onCancel={props.onClose}
        onSave={() => void save()}
      />
    </>
  );
};
