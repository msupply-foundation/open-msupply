import { createSignal, For, Show, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { Button } from '@/ui/elements/buttons/Button';
import { IconButton } from '@/ui/elements/buttons/IconButton';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { Table } from '@/ui/elements/table/Table';
import { Text } from '@/ui/elements/typography/Text';
import { EditIcon, PlusCircleIcon, TrashIcon } from '@/ui/icons';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import {
  DeleteCentralItemDirection,
  InsertCentralItemDirection,
  UpdateCentralItemDirection,
} from './itemLinks.generated';
import {
  canSaveDirection,
  deleteDirectionOutcome,
  directionInsertInput,
  directionUpdateInput,
  insertDirectionOutcome,
  nextDirectionPriority,
  updateDirectionOutcome,
  type DirectionDraft,
  type DirectionField,
  type ItemDirection,
} from './itemLinksEditor';
import type { CentralItem } from './itemEditor';
import { createCardError, ItemCard } from './ItemCard';

const DIRECTION_FIELDS: DirectionField[] = ['directions', 'priority'];

/*
 * The item's directions (the dosage text offered when it is dispensed), in
 * their order. Each is its own record: added, changed or deleted one at a
 * time, each in a short dialog saved when the user confirms. Deleting one
 * deletes it on every site, so it asks first.
 */
export const DirectionsCard = (props: {
  storeId: string;
  item: CentralItem;
  /** No other card is being edited. */
  canEdit: boolean;
  onSaved: () => void;
}) => {
  // undefined = closed; null = adding; a direction = changing that one.
  const [editing, setEditing] = createSignal<ItemDirection | null>();
  const [deleting, setDeleting] = createSignal<ItemDirection>();
  const deleteErrors = createCardError<never>([]);

  const confirmDelete = async (direction: ItemDirection) => {
    setDeleting(undefined);
    deleteErrors.clear();
    const saved = deleteErrors.show(
      deleteDirectionOutcome(
        await graphqlFetch(DeleteCentralItemDirection, {
          storeId: props.storeId,
          id: direction.id,
        })
      )
    );
    if (saved) props.onSaved();
  };

  return (
    <ItemCard
      title={t('label.directions')}
      testId="item-directions-card"
      canEdit={false}
      onEdit={() => {}}
      actions={
        <Show when={props.canEdit}>
          <Button
            variant="ghost"
            size="small"
            icon={<PlusCircleIcon />}
            data-testid="item-direction-add"
            onClick={() => setEditing(null)}
          >
            {t('configure.items.add-direction')}
          </Button>
        </Show>
      }
    >
      <Show when={deleteErrors.errorOn('form')}>
        {message => (
          <Alert severity="error" testId="item-direction-delete-error">
            {message()}
          </Alert>
        )}
      </Show>
      <Show
        when={props.item.directions.length > 0}
        fallback={
          <Text variant="bodySmall">{t('configure.items.no-directions')}</Text>
        }
      >
        <Table label={t('label.directions')}>
          <thead>
            <tr>
              <th data-numeric>{t('label.order')}</th>
              <th>{t('label.directions')}</th>
              <th>{t('label.actions')}</th>
            </tr>
          </thead>
          <tbody>
            <For each={props.item.directions}>
              {direction => (
                <tr data-testid={`item-direction-${direction.id}`}>
                  <td data-numeric>{direction.priority}</td>
                  <td>{direction.directions}</td>
                  <td>
                    <Show when={props.canEdit}>
                      <IconButton
                        icon={<EditIcon />}
                        label={t('configure.items.edit-direction')}
                        size="small"
                        data-testid={`item-direction-edit-${direction.id}`}
                        onClick={() => setEditing(direction)}
                      />
                      <IconButton
                        icon={<TrashIcon />}
                        label={t('configure.items.delete-direction')}
                        variant="danger"
                        size="small"
                        data-testid={`item-direction-delete-${direction.id}`}
                        onClick={() => setDeleting(direction)}
                      />
                    </Show>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </Table>
      </Show>
      <Show when={editing() !== undefined}>
        <DirectionDialog
          storeId={props.storeId}
          item={props.item}
          direction={editing() ?? undefined}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            props.onSaved();
          }}
        />
      </Show>
      <ConfirmDialog
        open={deleting() !== undefined}
        title={t('configure.items.delete-direction')}
        message={t('configure.items.delete-direction-confirm')}
        confirmLabel={t('button.delete')}
        confirmVariant="danger"
        onClose={() => setDeleting(undefined)}
        onConfirm={() => {
          const direction = deleting();
          if (direction) void confirmDelete(direction);
        }}
      />
    </ItemCard>
  );
};

const DirectionDialog = (props: {
  storeId: string;
  item: CentralItem;
  /** The direction being changed; absent to add one. */
  direction?: ItemDirection;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const [draft, setDraft] = createSignal<DirectionDraft>(
    untrack(() =>
      props.direction
        ? {
            directions: props.direction.directions,
            priority: props.direction.priority,
          }
        : {
            directions: '',
            priority: nextDirectionPriority(props.item.directions),
          }
    )
  );
  const [saving, setSaving] = createSignal(false);
  const errors = createCardError(DIRECTION_FIELDS);
  const update = (patch: Partial<DirectionDraft>) => {
    setDraft({ ...draft(), ...patch });
    errors.touched(Object.keys(patch));
  };

  const save = async () => {
    if (saving() || !canSaveDirection(draft())) return;
    setSaving(true);
    errors.clear();
    const direction = props.direction;
    const outcome = direction
      ? updateDirectionOutcome(
          await graphqlFetch(UpdateCentralItemDirection, {
            storeId: props.storeId,
            input: directionUpdateInput(direction, draft()),
          })
        )
      : insertDirectionOutcome(
          await graphqlFetch(InsertCentralItemDirection, {
            storeId: props.storeId,
            input: directionInsertInput(generateUUID(), props.item.id, draft()),
          })
        );
    setSaving(false);
    if (errors.show(outcome)) props.onSaved();
  };

  return (
    <RecordEditDialog
      title={
        props.direction
          ? t('configure.items.edit-direction')
          : t('configure.items.add-direction')
      }
      testId="item-direction-modal"
      saving={saving()}
      canSave={canSaveDirection(draft())}
      error={errors.errorOn('form')}
      errorTestId="item-direction-save-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('label.directions')} required>
        <TextArea
          label={t('label.directions')}
          hideLabel
          required
          rows={3}
          data-testid="item-direction-text-input"
          errorTestId="item-direction-text-error"
          disabled={saving()}
          value={draft().directions}
          error={errors.errorOn('directions')}
          onInput={e => update({ directions: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.order')}>
        <NumberField
          label={t('label.order')}
          hideLabel
          data-testid="item-direction-order-input"
          disabled={saving()}
          value={draft().priority}
          error={errors.errorOn('priority')}
          onChange={priority => update({ priority: priority ?? 0 })}
        />
      </FieldRow>
    </RecordEditDialog>
  );
};
