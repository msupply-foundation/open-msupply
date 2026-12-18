import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import { getFlagCell, getNumberCell } from '@/ui/elements/table/tableHelpers';
import { PlusCircleIcon } from '@/ui/icons';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { ActiveStatusBadge } from '../shared/ActiveStatus';
import {
  CentralVvmStatuses,
  CentralVvmStatusReasons,
} from './vvmStatuses.generated';
import {
  nextPriority,
  sortedVvmStatuses,
  type VvmReason,
  type VvmStatus,
} from './vvmStatusEditor';
import { VvmStatusEditDialog } from './VvmStatusEditDialog';

/*
 * Configure › Master data › VVM statuses (#3326) — the states a vaccine vial
 * monitor can show, active and inactive, in priority order (the order stock is
 * picked in). Add one, or open one to change its description, code and
 * priority, whether stock at it must not be issued, the reason recorded when
 * stock reaches it, or to make it inactive or active again (a status is never
 * deleted: stock and its history refer to it). Each change is saved when the
 * user confirms it.
 *
 * Built in the Units pattern (configure/units/). Reached only on a central
 * server that owns its central data, by a user with EDIT_CENTRAL_DATA here
 * (the registry's gate); the server checks it again.
 */
const VvmStatusesPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  // undefined = closed; null = adding; a status = changing that one.
  const [editing, setEditing] = createSignal<VvmStatus | null | undefined>();

  const [data, { refetch }] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralVvmStatuses, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.vvmStatus.vvmStatuses
        : undefined;
    }
  );
  // The reasons a status can link to, and the names the list shows for them.
  const [reasonData] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralVvmStatusReasons, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.reasonOption.reasonOptions.nodes
        : undefined;
    }
  );
  // Non-suspending: the list refetches behind the open dialog after a save.
  const statuses = createMemo(() =>
    sortedVvmStatuses(gated(data)?.nodes ?? [])
  );
  const reasons = (): readonly VvmReason[] => gated(reasonData) ?? [];
  const reasonName = (id: string | null) =>
    id ? (reasons().find(reason => reason.id === id)?.reason ?? '') : '';

  const openAdd = () => setEditing(null);
  createAddAction({ name: 'configure.vvm-statuses.add', run: openAdd });

  const columns = (): Column<VvmStatus, never>[] => [
    {
      c: { key: 'priority' },
      header: () => t('configure.vvm-statuses.priority'),
      ...getNumberCell(),
    },
    {
      c: { key: 'description' },
      header: () => t('label.description'),
      meta: { headerPosition: 'primary' },
    },
    {
      c: { key: 'code' },
      header: () => t('label.code'),
    },
    {
      c: { key: 'unusable' },
      header: () => t('configure.vvm-statuses.unusable-column'),
      ...getFlagCell(
        t('configure.vvm-statuses.unusable-column'),
        undefined,
        'warning'
      ),
    },
    {
      c: { accessor: row => row.reasonId ?? '', id: 'reason' },
      header: () => t('label.reason'),
      // Read in the cell, not the accessor: the reasons can arrive after the
      // statuses, and the cell re-renders when they do.
      cell: ctx => reasonName(ctx.row.original.reasonId),
    },
    {
      c: { accessor: row => row.isActive, id: 'status' },
      header: () => t('label.status'),
      cell: ctx => <ActiveStatusBadge isActive={ctx.row.original.isActive} />,
    },
  ];

  return (
    <ConfigurePageFrame
      title={t('configure.page.vvm-statuses')}
      scope={t('configure.scope.every-store')}
      fillBody
      actions={
        <Button
          icon={<PlusCircleIcon />}
          shortcut={ALT_N}
          data-testid="new-vvm-status-button"
          onClick={openAdd}
        >
          {t('configure.vvm-statuses.add')}
        </Button>
      }
    >
      <DataTable
        columns={columns()}
        rows={statuses()}
        rowKey={row => row.id}
        loading={data.loading}
        onRowClick={status => setEditing(status)}
        emptyMessage={t('messages.no-vvm-statuses')}
      />
      <Show when={editing() !== undefined}>
        <VvmStatusEditDialog
          storeId={params.storeId}
          status={editing() ?? undefined}
          nextPriority={nextPriority(gated(data)?.nodes ?? [])}
          reasons={reasons()}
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

export default VvmStatusesPage;
