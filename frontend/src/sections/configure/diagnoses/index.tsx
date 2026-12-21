import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { todayCalendarDate } from '@/intl/calendarDate';
import { Button } from '@/ui/elements/buttons/Button';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import { getDateCell, getTextCell } from '@/ui/elements/table/tableHelpers';
import { PlusCircleIcon } from '@/ui/icons';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { CentralDiagnoses } from './diagnoses.generated';
import { isEnded, sortedDiagnoses, type Diagnosis } from './diagnosisEditor';
import {
  DiagnosisDeleteDialog,
  DiagnosisEditDialog,
} from './DiagnosisEditDialog';

/*
 * Configure › Master data › Diagnoses (#3326) — every diagnosis a prescription
 * can name, ended ones too (past their valid-until date, marked Ended). Add
 * one, open one to change it or end it with a valid-until date, or delete it
 * from there — refused while a prescription names it. Each change is saved
 * when the user confirms it. Built in Units' pattern (configure/units/).
 *
 * Reached only on a central server that owns its central data, by a user with
 * EDIT_CENTRAL_DATA here (the registry's gate); the server checks it again.
 */
const DiagnosesPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  // undefined = closed; null = adding; a diagnosis = changing that one.
  const [editing, setEditing] = createSignal<Diagnosis | null | undefined>();
  // The diagnosis being deleted (the confirmation is open), if any.
  const [deleting, setDeleting] = createSignal<Diagnosis | undefined>();

  const [data, { refetch }] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralDiagnoses, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.diagnosis.diagnoses
        : undefined;
    }
  );
  // Non-suspending: the list refetches behind an open dialog after a save.
  const diagnoses = createMemo(() => sortedDiagnoses(gated(data)?.nodes ?? []));

  const openAdd = () => setEditing(null);
  createAddAction({ name: 'configure.diagnoses.add', run: openAdd });

  const columns = (): Column<Diagnosis, never>[] => {
    const today = todayCalendarDate();
    return [
      {
        c: { key: 'code' },
        header: () => t('label.code'),
        meta: { headerPosition: 'primary' },
      },
      {
        c: { key: 'description' },
        header: () => t('label.description'),
        ...getTextCell(),
      },
      {
        c: { accessor: row => row.notes ?? '', id: 'notes' },
        header: () => t('label.notes'),
        ...getTextCell(),
      },
      {
        c: { accessor: row => row.validTill ?? null, id: 'validTill' },
        header: () => t('label.valid-until'),
        ...getDateCell(),
      },
      {
        c: { accessor: row => isEnded(row, today), id: 'status' },
        header: () => t('label.status'),
        cell: ctx =>
          isEnded(ctx.row.original, today) ? (
            <StatusBadge
              label={t('configure.diagnoses.ended')}
              tone="neutral"
            />
          ) : (
            <StatusBadge label={t('label.active')} tone="success" />
          ),
      },
    ];
  };

  return (
    <ConfigurePageFrame
      title={t('configure.page.diagnoses')}
      scope={t('configure.scope.every-store')}
      fillBody
      actions={
        <Button
          icon={<PlusCircleIcon />}
          shortcut={ALT_N}
          data-testid="new-diagnosis-button"
          onClick={openAdd}
        >
          {t('configure.diagnoses.add')}
        </Button>
      }
    >
      <DataTable
        columns={columns()}
        rows={diagnoses()}
        rowKey={row => row.id}
        loading={data.loading}
        onRowClick={diagnosis => setEditing(diagnosis)}
        emptyMessage={t('configure.diagnoses.empty')}
      />
      <Show when={editing() !== undefined}>
        <DiagnosisEditDialog
          storeId={params.storeId}
          diagnosis={editing() ?? undefined}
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
        {diagnosis => (
          <DiagnosisDeleteDialog
            storeId={params.storeId}
            diagnosis={diagnosis()}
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

export default DiagnosesPage;
