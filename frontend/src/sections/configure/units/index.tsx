import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import { getNumberCell, getTextCell } from '@/ui/elements/table/tableHelpers';
import { PlusCircleIcon } from '@/ui/icons';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { ActiveStatusBadge } from '../shared/ActiveStatus';
import { CentralUnits } from './units.generated';
import { nextIndex, sortedUnits, type Unit } from './unitEditor';
import { UnitEditDialog } from './UnitEditDialog';

/*
 * Configure › Master data › Units (#3326) — every unit an item can be counted
 * in, active and inactive, in their order. Add one, or open one to change its
 * name, description and order or to make it inactive or active again (a unit
 * is never deleted: items and history refer to it). Each change is saved when
 * the user confirms it.
 *
 * THE WORKED EXAMPLE for the other Configure lists: ConfigurePageFrame around
 * a DataTable with the list's own columns, a RecordEditDialog with the list's
 * own fields, and unitEditor.ts for the draft, the inputs and the error rules.
 *
 * Reached only on a central server that owns its central data, by a user with
 * EDIT_CENTRAL_DATA here (the registry's gate); the server checks it again.
 */
const UnitsPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  // undefined = closed; null = adding; a unit = changing that one.
  const [editing, setEditing] = createSignal<Unit | null | undefined>();

  const [data, { refetch }] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralUnits, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.unit.units
        : undefined;
    }
  );
  // Non-suspending: the list refetches behind the open dialog after a save.
  const units = createMemo(() => sortedUnits(gated(data)?.nodes ?? []));

  const openAdd = () => setEditing(null);
  createAddAction({ name: 'button.add-unit', run: openAdd });

  const columns = (): Column<Unit, never>[] => [
    {
      c: { key: 'name' },
      header: () => t('label.name'),
      meta: { headerPosition: 'primary' },
    },
    {
      c: { accessor: row => row.description ?? '', id: 'description' },
      header: () => t('label.description'),
      ...getTextCell(),
    },
    {
      c: { key: 'index' },
      header: () => t('label.order'),
      ...getNumberCell(),
    },
    {
      c: { accessor: row => row.isActive, id: 'status' },
      header: () => t('label.status'),
      cell: ctx => <ActiveStatusBadge isActive={ctx.row.original.isActive} />,
    },
  ];

  return (
    <ConfigurePageFrame
      title={t('label.units')}
      scope={t('configure.scope.every-store')}
      fillBody
      actions={
        <Button
          icon={<PlusCircleIcon />}
          shortcut={ALT_N}
          data-testid="new-unit-button"
          onClick={openAdd}
        >
          {t('button.add-unit')}
        </Button>
      }
    >
      <DataTable
        columns={columns()}
        rows={units()}
        rowKey={row => row.id}
        loading={data.loading}
        onRowClick={unit => setEditing(unit)}
        emptyMessage={t('error.no-units')}
      />
      <Show when={editing() !== undefined}>
        <UnitEditDialog
          storeId={params.storeId}
          unit={editing() ?? undefined}
          nextIndex={nextIndex(gated(data)?.nodes ?? [])}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            void refetch();
          }}
        />
      </Show>
    </ConfigurePageFrame>
  );
};

export default UnitsPage;
