import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import { getNumberCell } from '@/ui/elements/table/tableHelpers';
import { PlusCircleIcon } from '@/ui/icons';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { CentralLocationTypes } from './locationTypes.generated';
import { sortedLocationTypes, type LocationType } from './locationTypeEditor';
import { LocationTypeEditDialog } from './LocationTypeEditDialog';
import { LocationTypeDeleteDialog } from './LocationTypeDeleteDialog';

/*
 * Configure › Master data › Location types (#3326) — the kinds of storage
 * location (a fridge, a freezer, a cold room) and the temperature range each
 * keeps, coldest first. Add one, open one to change it, or delete one nothing
 * refers to (the server refuses while a location, item or requisition line
 * does). Each change is saved when the user confirms it.
 *
 * Built in the Units pattern (configure/units/). Reached only on a central
 * server that owns its central data, by a user with EDIT_CENTRAL_DATA here
 * (the registry's gate); the server checks it again.
 */
const LocationTypesPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  // undefined = closed; null = adding; a location type = changing that one.
  const [editing, setEditing] = createSignal<LocationType | null | undefined>();
  const [deleting, setDeleting] = createSignal<LocationType | undefined>();

  const [data, { refetch }] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralLocationTypes, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.locationType.locationTypes
        : undefined;
    }
  );
  // Non-suspending: the list refetches behind an open dialog after a save.
  const locationTypes = createMemo(() =>
    sortedLocationTypes(gated(data)?.nodes ?? [])
  );

  const openAdd = () => setEditing(null);
  createAddAction({ name: 'configure.location-types.add', run: openAdd });

  const columns = (): Column<LocationType, never>[] => [
    {
      c: { key: 'name' },
      header: () => t('label.name'),
      meta: { headerPosition: 'primary' },
    },
    {
      c: { key: 'code' },
      header: () => t('label.code'),
    },
    {
      c: { key: 'minTemperature' },
      header: () => t('configure.location-types.min-temperature'),
      ...getNumberCell(),
    },
    {
      c: { key: 'maxTemperature' },
      header: () => t('configure.location-types.max-temperature'),
      ...getNumberCell(),
    },
  ];

  return (
    <ConfigurePageFrame
      title={t('configure.page.location-types')}
      scope={t('configure.scope.every-store')}
      fillBody
      actions={
        <Button
          icon={<PlusCircleIcon />}
          shortcut={ALT_N}
          data-testid="new-location-type-button"
          onClick={openAdd}
        >
          {t('configure.location-types.add')}
        </Button>
      }
    >
      <DataTable
        columns={columns()}
        rows={locationTypes()}
        rowKey={row => row.id}
        loading={data.loading}
        onRowClick={locationType => setEditing(locationType)}
        emptyMessage={t('configure.location-types.empty')}
      />
      <Show when={editing() !== undefined}>
        <LocationTypeEditDialog
          storeId={params.storeId}
          locationType={editing() ?? undefined}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            void refetch();
          }}
          onDelete={locationType => {
            setEditing(undefined);
            setDeleting(locationType);
          }}
        />
      </Show>
      <Show when={deleting()}>
        {locationType => (
          <LocationTypeDeleteDialog
            storeId={params.storeId}
            locationType={locationType()}
            onClose={() => setDeleting(undefined)}
            onDeleted={() => {
              setDeleting(undefined);
              void refetch();
            }}
          />
        )}
      </Show>
    </ConfigurePageFrame>
  );
};

export default LocationTypesPage;
