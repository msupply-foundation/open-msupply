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
import { CentralAbbreviations } from './abbreviations.generated';
import { sortedAbbreviations, type Abbreviation } from './abbreviationEditor';
import {
  AbbreviationDeleteDialog,
  AbbreviationEditDialog,
} from './AbbreviationEditDialog';

/*
 * Configure › Master data › Abbreviations (#3326) — the short text a dispenser
 * types in prescription directions ("bd") and what it expands to ("twice a
 * day"). Add one, open one to change it, or delete it from there (nothing
 * refers to an abbreviation, so the server deletes it outright). Each change
 * is saved when the user confirms it. Built in Units' pattern
 * (configure/units/).
 *
 * Reached only on a central server that owns its central data, by a user with
 * EDIT_CENTRAL_DATA here (the registry's gate); the server checks it again.
 */
const AbbreviationsPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  // undefined = closed; null = adding; an abbreviation = changing that one.
  const [editing, setEditing] = createSignal<Abbreviation | null | undefined>();
  // The abbreviation being deleted (the confirmation is open), if any.
  const [deleting, setDeleting] = createSignal<Abbreviation | undefined>();

  const [data, { refetch }] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralAbbreviations, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.abbreviation.abbreviations
        : undefined;
    }
  );
  // Non-suspending: the list refetches behind an open dialog after a save.
  const abbreviations = createMemo(() =>
    sortedAbbreviations(gated(data)?.nodes ?? [])
  );

  const openAdd = () => setEditing(null);
  createAddAction({ name: 'configure.abbreviations.add', run: openAdd });

  const columns = (): Column<Abbreviation, never>[] => [
    {
      c: { key: 'text' },
      header: () => t('label.abbreviation'),
      meta: { headerPosition: 'primary' },
    },
    {
      c: { key: 'expansion' },
      header: () => t('configure.abbreviations.expansion'),
      ...getTextCell(),
    },
  ];

  return (
    <ConfigurePageFrame
      title={t('configure.page.abbreviations')}
      scope={t('configure.abbreviations.scope')}
      fillBody
      actions={
        <Button
          icon={<PlusCircleIcon />}
          shortcut={ALT_N}
          data-testid="new-abbreviation-button"
          onClick={openAdd}
        >
          {t('configure.abbreviations.add')}
        </Button>
      }
    >
      <DataTable
        columns={columns()}
        rows={abbreviations()}
        rowKey={row => row.id}
        loading={data.loading}
        onRowClick={abbreviation => setEditing(abbreviation)}
        emptyMessage={t('configure.abbreviations.empty')}
      />
      <Show when={editing() !== undefined}>
        <AbbreviationEditDialog
          storeId={params.storeId}
          abbreviation={editing() ?? undefined}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            void refetch();
          }}
          onDelete={() => {
            // In place of the edit dialog, never on top of it.
            setDeleting(editing() ?? undefined);
            setEditing(undefined);
          }}
        />
      </Show>
      <Show when={deleting()}>
        {abbreviation => (
          <AbbreviationDeleteDialog
            storeId={params.storeId}
            abbreviation={abbreviation()}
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

export default AbbreviationsPage;
