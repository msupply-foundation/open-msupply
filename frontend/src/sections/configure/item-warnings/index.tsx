import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import { getTextCell } from '@/ui/elements/table/tableHelpers';
import { PlusCircleIcon } from '@/ui/icons';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { CentralItemWarnings } from './itemWarnings.generated';
import { sortedWarnings, type Warning } from './itemWarningEditor';
import { ItemWarningEditDialog } from './ItemWarningEditDialog';

/*
 * Configure › Master data › Item warnings (#3326) — every warning an item can
 * carry (a code and the text shown with the item). Add one, or open one to
 * change its code or text. There is no delete, nor an inactive state: the
 * server has neither yet. Each change is saved when the user confirms it.
 * Attaching warnings to an item is on the item's own page.
 *
 * Reached only on a central server that owns its central data, by a user with
 * EDIT_CENTRAL_DATA here (the registry's gate); the server checks it again.
 */
const ItemWarningsPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  // undefined = closed; null = adding; a warning = changing that one.
  const [editing, setEditing] = createSignal<Warning | null | undefined>();

  const [data, { refetch }] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralItemWarnings, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.itemWarning.warnings
        : undefined;
    }
  );
  // Non-suspending: the list refetches behind the open dialog after a save.
  const warnings = createMemo(() => sortedWarnings(gated(data)?.nodes ?? []));

  const openAdd = () => setEditing(null);
  createAddAction({ name: 'configure.item-warnings.add', run: openAdd });

  const columns = (): Column<Warning, never>[] => [
    {
      c: { key: 'code' },
      header: () => t('label.code'),
      meta: { headerPosition: 'primary' },
    },
    {
      c: { key: 'warningText' },
      header: () => t('configure.item-warnings.text'),
      ...getTextCell({ wrapLines: 2 }),
    },
  ];

  return (
    <ConfigurePageFrame
      title={t('configure.page.item-warnings')}
      scope={t('configure.scope.every-store')}
      fillBody
      actions={
        <Button
          icon={<PlusCircleIcon />}
          shortcut={ALT_N}
          data-testid="new-item-warning-button"
          onClick={openAdd}
        >
          {t('configure.item-warnings.add')}
        </Button>
      }
    >
      <DataTable
        columns={columns()}
        rows={warnings()}
        rowKey={row => row.id}
        loading={data.loading}
        onRowClick={warning => setEditing(warning)}
        emptyMessage={t('configure.item-warnings.empty')}
      />
      <Show when={editing() !== undefined}>
        <ItemWarningEditDialog
          storeId={params.storeId}
          warning={editing() ?? undefined}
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

export default ItemWarningsPage;
