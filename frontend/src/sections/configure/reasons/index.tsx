import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { Select } from '@/ui/elements/selectors/Select';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import { PlusCircleIcon } from '@/ui/icons';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { ActiveStatusBadge } from '../shared/ActiveStatus';
import { CentralReasonOptions } from './reasons.generated';
import {
  isReasonType,
  listedReasons,
  REASON_TYPE_LABEL_KEYS,
  REASON_TYPES,
  type ReasonOption,
  type ReasonType,
} from './reasonEditor';
import { ReasonEditDialog } from './ReasonEditDialog';

/*
 * Configure › Master data › Reasons (#3326) — the reasons users pick from when
 * stock is adjusted up or down, returned, short or over on a shipment or a
 * requisition line, or wasted from an open or closed vial. Each type's reasons
 * read as one list (the types in a fixed order, each alphabetical), and the
 * list can be narrowed to one type. Add one, or open one to reword it, move it
 * to another type, or make it inactive or active again (a reason is never
 * deleted). Each change is saved when the user confirms it.
 *
 * Built in the Units pattern (configure/units/). Reached only on a central
 * server that owns its central data, by a user with EDIT_CENTRAL_DATA here
 * (the registry's gate); the server checks it again.
 */

/** The type filter's value for "every type". */
const ALL_TYPES = 'all';

const ReasonsPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  // undefined = closed; null = adding; a reason = changing that one.
  const [editing, setEditing] = createSignal<ReasonOption | null | undefined>();
  const [type, setType] = createSignal<ReasonType | undefined>();

  const [data, { refetch }] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralReasonOptions, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.reasonOption.reasonOptions
        : undefined;
    }
  );
  // Non-suspending: the list refetches behind the open dialog after a save.
  const reasons = createMemo(() =>
    listedReasons(gated(data)?.nodes ?? [], type())
  );

  const openAdd = () => setEditing(null);
  createAddAction({ name: 'configure.reasons.add', run: openAdd });

  const typeOptions = () => [
    { value: ALL_TYPES, label: t('configure.reasons.all-types') },
    ...REASON_TYPES.map(value => ({
      value,
      label: t(REASON_TYPE_LABEL_KEYS[value]),
    })),
  ];

  const columns = (): Column<ReasonOption, never>[] => [
    {
      c: { accessor: row => t(REASON_TYPE_LABEL_KEYS[row.type]), id: 'type' },
      header: () => t('label.type'),
    },
    {
      c: { key: 'reason' },
      header: () => t('label.reason'),
      meta: { headerPosition: 'primary' },
    },
    {
      c: { accessor: row => row.isActive, id: 'status' },
      header: () => t('label.status'),
      cell: ctx => <ActiveStatusBadge isActive={ctx.row.original.isActive} />,
    },
  ];

  return (
    <ConfigurePageFrame
      title={t('configure.page.reasons')}
      scope={t('configure.scope.every-store')}
      fillBody
      actions={
        <Button
          icon={<PlusCircleIcon />}
          shortcut={ALT_N}
          data-testid="new-reason-button"
          onClick={openAdd}
        >
          {t('configure.reasons.add')}
        </Button>
      }
    >
      <DataTable
        columns={columns()}
        rows={reasons()}
        rowKey={row => row.id}
        loading={data.loading}
        onRowClick={reason => setEditing(reason)}
        emptyMessage={
          type()
            ? t('configure.reasons.empty-type')
            : t('configure.reasons.empty')
        }
        filters={
          <Select
            label={t('label.type')}
            size="small"
            testId="reason-type-filter"
            options={typeOptions()}
            value={type() ?? ALL_TYPES}
            onValueChange={value =>
              setType(isReasonType(value) ? value : undefined)
            }
          />
        }
      />
      <Show when={editing() !== undefined}>
        <ReasonEditDialog
          storeId={params.storeId}
          reason={editing() ?? undefined}
          initialType={type()}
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

export default ReasonsPage;
