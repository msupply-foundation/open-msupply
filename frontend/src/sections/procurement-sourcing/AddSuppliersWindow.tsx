import {
  createMemo,
  createResource,
  createSignal,
  Show,
  type Component,
} from 'solid-js';
import { t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import {
  customFieldDefinitions,
  customFieldFilters,
  type CustomFieldFilterState,
} from '@/domain/customFields';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { SearchField } from '@/ui/elements/inputs/SearchField';
import { FilterBar } from '@/ui/elements/selectors/FilterBar';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import { getCellDefinition } from '@/ui/elements/table/tableHelpers';
import { browserTimezoneOffsetHours } from '../procurement-overview/tenderOverview';
import {
  addDisabled,
  addLabel,
  emptyMessage,
  invitableFilter,
  inviteError,
  isNarrowed,
  listedSuppliers,
  nextTicked,
  openWindowState,
  SUPPLIER_SCOPE,
  toggleTicked,
  windowTitle,
  type AddSuppliersNarrowing,
  type InvitableSupplier,
} from './addSuppliers';
import { insertVariables } from './invitedSuppliers';
import {
  InsertTenderSuppliers,
  TenderInvitableSuppliers,
  type TenderInvitableSuppliersVariables,
} from './tenderSuppliers.generated';
import { useWindowSaves } from '../procurement/frame/windowSaves';

export interface AddSuppliersWindowProps {
  open: boolean;
  onClose: () => void;
  storeId: string;
  tenderId: string;
  direct: boolean;
  /** The name ids already invited, so a stale list never offers them. */
  invitedNameIds: string[];
  /** Called once the suppliers are invited, before the window closes. */
  onInvited: () => void;
}

// The Add suppliers window (spec/procurement/sourcing ui-surface SR2): the
// store's suppliers that can still be invited, narrowed by a name-or-code
// search and the supplier custom-field filters, ticked and invited in one
// action. Mounted only while open, so it opens with nothing ticked and nothing
// narrowed.
export const AddSuppliersWindow: Component<AddSuppliersWindowProps> = props => (
  <Show when={props.open}>
    <Body {...props} />
  </Show>
);

const Body: Component<AddSuppliersWindowProps> = props => {
  const track = useWindowSaves('source:add-suppliers');
  const initial = openWindowState();
  const [narrowing, setNarrowing] = createSignal<AddSuppliersNarrowing>(
    initial.narrowing
  );
  const [ticked, setTicked] = createSignal<string[]>(initial.ticked);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string>();

  // The supplier list's custom-field filters: the shared scope-keyed cache,
  // read without suspending. Memoised so the chips keep their identity while
  // a filter is edited.
  const cfReader = customFieldDefinitions(SUPPLIER_SCOPE);
  const cfDefs = () => cfReader.noSuspense();
  const cfFilters = createMemo(() => customFieldFilters(cfDefs()));

  // Keyed by the serialised variables, so an equal narrowing doesn't re-read.
  // Read without suspending: narrowing re-reads it under the open window.
  const [data] = createResource(
    () =>
      JSON.stringify({
        storeId: props.storeId,
        tenderId: props.tenderId,
        filter: invitableFilter(narrowing(), cfDefs()),
      }),
    async serialised => {
      const result = await graphqlFetch(
        TenderInvitableSuppliers,
        JSON.parse(serialised) as TenderInvitableSuppliersVariables
      );
      return result.kind === 'success' &&
        result.data.tenderInvitableSuppliers.__typename ===
          'TenderInvitableSupplierConnector'
        ? result.data.tenderInvitableSuppliers.nodes
        : [];
    }
  );
  const listed = (): InvitableSupplier[] =>
    listedSuppliers(gated(data) ?? [], props.invitedNameIds);

  const columns = (): Column<InvitableSupplier, never>[] => [
    {
      c: { key: 'name' },
      header: () => t('label.supplier'),
      ...getCellDefinition('name', { headerPosition: 'primary' }),
    },
    {
      c: { key: 'code' },
      header: () => t('label.code'),
      ...getCellDefinition('code'),
    },
  ];

  const add = async () => {
    const nameIds = ticked();
    if (addDisabled(nameIds.length) || saving()) return;
    setSaving(true);
    setError(undefined);
    const result = await track(
      graphqlFetch(
        InsertTenderSuppliers,
        insertVariables(
          props.storeId,
          props.tenderId,
          nameIds,
          browserTimezoneOffsetHours()
        )
      ),
      sent =>
        sent.kind === 'success' && !inviteError(sent.data.insertTenderSuppliers)
    );
    setSaving(false);
    if (result.kind !== 'success') return;
    const refused = inviteError(result.data.insertTenderSuppliers);
    if (refused) {
      setError(refused);
      return;
    }
    props.onInvited();
    props.onClose();
  };

  return (
    <Dialog
      open
      dismissable={!saving()}
      onClose={props.onClose}
      size="large"
      width="form"
      holdHeight
      title={windowTitle(props.direct)}
      testId="tender-add-suppliers-window"
      actionsLead={
        <Show when={error()}>
          <Alert severity="error">{error()}</Alert>
        </Show>
      }
      actions={
        <>
          <CancelButton
            data-testid="dialog-button-cancel"
            onClick={props.onClose}
          />
          <Button
            confirms="plain"
            data-testid="dialog-button-ok"
            loading={saving()}
            disabled={addDisabled(ticked().length)}
            onClick={() => void add()}
          >
            {addLabel(ticked().length)}
          </Button>
        </>
      }
    >
      <DataTable
        dialogTable
        columns={columns()}
        rows={listed()}
        rowKey={r => r.id}
        loading={data.loading}
        showFullScreen={false}
        filters={
          <>
            <SearchField
              label={t('placeholder.search-by-name-or-code')}
              placeholder={t('placeholder.search-by-name-or-code')}
              value={narrowing().search}
              onSearch={search => setNarrowing({ ...narrowing(), search })}
            />
            <Show when={cfFilters().length > 0}>
              <FilterBar
                filters={cfFilters()}
                filter={narrowing().customFields}
                onChange={(customFields: CustomFieldFilterState) =>
                  setNarrowing({ ...narrowing(), customFields })
                }
              />
            </Show>
          </>
        }
        emptyMessage={emptyMessage(isNarrowed(narrowing()))}
        enableSelection
        selectedIds={ticked()}
        onSelectionChange={ids =>
          setTicked(nextTicked(ticked(), ids, props.direct))
        }
        onRowClick={row =>
          setTicked(toggleTicked(ticked(), row.id, props.direct))
        }
      />
    </Dialog>
  );
};
