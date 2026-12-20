import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated, notFound } from '@/api/gated';
import { t } from '@/intl';
import { Page } from '@/ui/layout/Page/Page';
import { Header } from '@/ui/layout/Header/Header';
import { Breadcrumb } from '@/ui/layout/Header/Breadcrumb';
import { HeaderButtons } from '@/ui/layout/Header/HeaderButtons';
import { Button } from '@/ui/elements/buttons/Button';
import { NotFoundNotice } from '@/ui/elements/feedback/NotFoundNotice';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import {
  DataTable,
  type Column,
  type SortState,
} from '@/ui/elements/table/DataTable';
import { getNumberCell } from '@/ui/elements/table/tableHelpers';
import { createTableConfig } from '@/api/createTableConfig';
import { PlusCircleIcon } from '@/ui/icons';
import { useUrlQueryState } from '@/list/urlQueryState';
import { initialPageSize, rememberPageSize } from '@/list/pageSize';
import { clampPageOffset, settledTotal } from '@/list/clampPageOffset';
import {
  ImmunisationProgram,
  VaccineCourseRows,
} from './immunisationPrograms.generated';
import {
  DEFAULT_COURSE_LIST_STATE,
  courseListVariables,
  demographicName,
  doseCount,
  inListOrder,
  type CourseListState,
  type CourseRow,
  type CourseSortKey,
} from './courseList';
import { CourseEditModal } from './CourseEditModal';
import { DeleteCoursesAction } from './DeleteCoursesAction';
import { courseDeleteReason, courseEditReason } from './courseAccess';

// S2 — the program detail: its course list (spec/immunisation-programs
// ui-surface S2). A list screen under a two-crumb trail — Immunizations › the
// program's name — composed from library components, so the page owns no CSS:
// Page + Header(Breadcrumb / HeaderButtons) + DataTable (which owns its own
// toolbar, pager and selection action bar).
//
// A row opens the course editor (S3) on that course; New vaccine course and
// the empty state's create action open it blank; a selection offers Delete
// (S4). No action footer of its own: the screen is left by the breadcrumb
// (controls › footer button identity).

const ProgramDetail: Component = () => {
  const params = useParams<{ storeId: string; programId: string }>();
  const navigate = useNavigate();
  const { query, setQuery } = useUrlQueryState<CourseListState>({
    ...DEFAULT_COURSE_LIST_STATE,
    first: initialPageSize(),
  });
  const [selectedIds, setSelectedIds] = createSignal<string[]>([]);
  // The editor is one dialog for create and edit (S3): `undefined` = shut,
  // `null` = open blank (create), an id = open on that course (edit).
  const [editing, setEditing] = createSignal<string | null | undefined>(
    undefined
  );

  // The standing-capability mirror (rules § access; ui-standards validation §
  // permission gating): without the central-data permission, New vaccine
  // course, the empty state's create action and Delete stay on screen,
  // disabled, with this reason beside them, and Alt+N is listed as
  // unavailable. Opening a course from its row is a read and is not gated: the
  // editor opens read-only, its Save disabled with the same reason. The
  // server stays the real guard.
  // Creating and saving a course are checked in the entered store; deleting
  // one across all the user's stores (courseAccess.ts).
  const editReason = courseEditReason;
  const deleteReason = courseDeleteReason;

  const openCreate = () => setEditing(null);
  const openEdit = (row: CourseRow) => setEditing(row.id);

  // Alt+N — this screen's add action (spec/keyboard KB-R2), declared once for
  // the two controls that trigger it: the header button and the empty state's
  // ghost button.
  createAddAction({
    name: 'button.new-vaccine-course',
    run: openCreate,
    disabledReason: editReason,
  });

  const tableConfig = createTableConfig({ tableId: 'vaccine-courses' });

  // The program (contract § the program detail) — one read per program id,
  // for the breadcrumb's name and to know the program exists: an id that is
  // not an immunisation program (another record's, a made-up one) reads as no
  // node, and the screen shows the not-found alert instead of an empty course
  // list whose New vaccine course would write against that id (#1746). Read
  // NON-SUSPENDING: the breadcrumb sits on a screen that stays open while the
  // editor dialog is up.
  const [program] = createResource(
    () => ({ storeId: params.storeId, id: params.programId }),
    async variables => {
      const result = await graphqlFetch(ImmunisationProgram, variables);
      if (result.kind !== 'success') return undefined;
      return result.data.programs.nodes[0] ?? null;
    }
  );
  const found = () => gated(program);
  const programName = () => found()?.name ?? '';
  const backToList = () =>
    navigate(`/${params.storeId}/configure/immunisations`);

  const variables = createMemo(() =>
    courseListVariables(params.programId, query())
  );

  // The course list (kdd/state-management): codegen output through the single
  // never-throwing query method. The resource SOURCE is the serialised
  // variables. Read non-suspending below: the list refetches while the editor
  // or the delete confirmation — native <dialog>s — can be open, and a suspend
  // there would detach the dialog and lose its backdrop.
  const [data, { refetch }] = createResource(
    () => JSON.stringify(variables()),
    async serialised => {
      const result = await graphqlFetch(
        VaccineCourseRows,
        JSON.parse(serialised) as ReturnType<typeof variables>
      );
      if (result.kind !== 'success') return undefined;
      return result.data.vaccineCourses;
    }
  );
  const list = () => gated(data);
  const rows = (): CourseRow[] => list()?.nodes ?? [];
  const totalCount = () => list()?.totalCount ?? 0;

  // A bulk delete of the last page's rows leaves the offset past the new end.
  clampPageOffset({
    total: () => settledTotal(data, page => page.totalCount),
    offset: () => query().offset,
    pageSize: () => query().first,
    setOffset: offset => setQuery({ ...query(), offset }),
  });

  const currentSort = (): SortState<CourseSortKey> | undefined => {
    const s = query().sort[0];
    return s ? { key: s.key, desc: s.desc ?? false } : undefined;
  };

  // Exactly ONE sort entry is ever recorded: the resolver applies the LAST
  // entry of the list it is sent (contract wire trap).
  const onSort = (key: CourseSortKey, desc: boolean) =>
    setQuery({ ...query(), sort: [{ key, desc }], offset: 0 });

  // A save closed the editor: the list reflects the change — that IS the
  // confirmation (controls › action feedback).
  const onSaved = () => {
    setEditing(undefined);
    void refetch();
  };

  // The delete run finished (every course, or stopped at a refusal): re-read
  // so the deleted rows leave. The selection is cleared when the delete
  // dialog CLOSES, not here — clearing it now would unmount the selection bar
  // the dialog lives in while its refusal notice is still being read.
  const onDeleteRun = () => void refetch();
  const onDeleteClosed = () => setSelectedIds([]);

  const columns = (): Column<CourseRow, CourseSortKey>[] => [
    {
      c: { key: 'name' },
      // The list's default sort and its ONLY sortable column.
      sortKey: 'name',
      header: () => t('label.name'),
      meta: { headerPosition: 'primary' },
    },
    {
      // The group's name; blank when the course has none (rules § the course).
      c: { accessor: demographicName, id: 'demographic' },
      header: () => t('label.target-demographic'),
    },
    {
      // The count of LIVE doses (rules § the program detail).
      c: { accessor: doseCount, id: 'doses' },
      header: () => t('label.doses'),
      ...getNumberCell(),
    },
  ];

  // Immunizations › the program's name (S2 § content). The parent crumb links
  // back to the list — how the screen is left.
  const crumbs = () => [
    {
      label: t('label.programs-immunisations'),
      to: `/${params.storeId}/configure/immunisations`,
    },
    { label: programName() },
  ];

  return (
    <Show
      when={found()}
      fallback={
        // Spinner while the program read is in flight, or under the global
        // error modal when it failed; one the server answers with no program
        // is the not-found alert, OK back to the list.
        <Show when={notFound(program)} fallback={<Spinner center />}>
          <NotFoundNotice
            testId="immunisation-program-not-found-notice"
            title={t('error.immunisation-program-not-found')}
            description={t('messages.click-to-return-to-immunisation-programs')}
            onClose={backToList}
          />
        </Show>
      }
    >
      <Page
        fillBody
        header={
          <Header>
            <Breadcrumb crumbs={crumbs()} />
            <HeaderButtons>
              <Button
                icon={<PlusCircleIcon />}
                shortcut={ALT_N}
                data-testid="new-vaccine-course-button"
                disabled={!!editReason()}
                disabledReason={editReason()}
                onClick={openCreate}
              >
                {t('button.new-vaccine-course')}
              </Button>
            </HeaderButtons>
          </Header>
        }
      >
        <DataTable
          columns={columns()}
          rows={rows()}
          rowKey={r => r.id}
          loading={data.loading}
          sort={currentSort()}
          onSort={onSort}
          // A row opens the editor on that course — a read, offered to
          // everyone.
          onRowClick={openEdit}
          emptyMessage={t('error.no-vaccine-courses')}
          empty={
            <Button
              variant="ghost"
              shortcut={ALT_N}
              data-testid="nothing-here-create-button"
              disabled={!!editReason()}
              disabledReason={editReason()}
              onClick={openCreate}
            >
              {t('button.create-a-new-one')}
            </Button>
          }
          enableSelection
          selectedIds={selectedIds()}
          onSelectionChange={setSelectedIds}
          // The table's own footer swaps the pager for the selection bar
          // (count + Delete + Clear) while rows are selected.
          selectionActions={
            <DeleteCoursesAction
              // In list order: a run deletes in the order the rows are shown
              // (rules § deleting courses).
              orderedIds={() => inListOrder(selectedIds(), rows())}
              disabledReason={deleteReason()}
              onRun={onDeleteRun}
              onClosed={onDeleteClosed}
            />
          }
          config={tableConfig.config()}
          setConfig={tableConfig.setConfig}
          onSaveGlobalDefault={
            tableConfig.offerGlobalDefault()
              ? tableConfig.saveGlobalTableConfig
              : undefined
          }
          saveGlobalDefaultReason={tableConfig.globalDefaultReason()}
          pagination={{
            offset: query().offset,
            pageSize: query().first,
            total: totalCount(),
            onOffsetChange: offset => setQuery({ ...query(), offset }),
            onPageSizeChange: first => {
              rememberPageSize(first);
              setQuery({ ...query(), first, offset: 0 });
            },
          }}
        />
        {/* Mounted only while open, so the dialog's ids exist exactly while it
          applies (e2e/TESTIDS.md) and a fresh draft is built per open. */}
        <Show when={editing() !== undefined}>
          <CourseEditModal
            storeId={params.storeId}
            programId={params.programId}
            courseId={editing() ?? undefined}
            readOnlyReason={editReason()}
            onClose={() => setEditing(undefined)}
            onSaved={onSaved}
          />
        </Show>
      </Page>
    </Show>
  );
};

export default ProgramDetail;
