import {
  createEffect,
  createResource,
  createSignal,
  Show,
  untrack,
} from 'solid-js';
import type { Component } from 'solid-js';
import { useLocation, useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { isCentralServer } from '@/api/serverInfo';
import { hasPermission } from '@/store/storeContext';
import { t } from '@/intl';
import { Page } from '@/ui/layout/Page/Page';
import { Header } from '@/ui/layout/Header/Header';
import { Breadcrumb } from '@/ui/layout/Header/Breadcrumb';
import { HeaderButtons } from '@/ui/layout/Header/HeaderButtons';
import { HeaderToolbar } from '@/ui/layout/Header/HeaderToolbar';
import { ContentFooter } from '@/ui/layout/ContentFooter/ContentFooter';
import { ContentFooterActions } from '@/ui/layout/ContentFooter/ContentFooterActions';
import { Tabs, TabList, TabPanel, type TabDef } from '@/ui/elements/tabs/Tabs';
import { Button } from '@/ui/elements/buttons/Button';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import {
  AlertCircleIcon,
  CheckIcon,
  PrinterIcon,
  TrashIcon,
  XCircleIcon,
} from '@/ui/icons';
import { createFlash } from '@/ui/utils/createFlash';
import { PRINT_LABEL_ASSET_URL } from '@/config';
import {
  LabelPrintOutcomeDialog,
  printLabels,
  printOutcomeReport,
  type LabelPrintOutcome,
} from '@/domain/labelPrinter';
import { ActivityLogPanel } from '@/domain/activityLog';
import { createConfirmOnLeave } from '@/domain/confirmOnLeave';
import {
  AssetById,
  DeleteAsset,
  UpdateAsset,
  type AssetDetailFragment,
} from '../equipment.generated';
import { isColdRoom } from '../equipment';
import {
  buildUpdateInput,
  formFromAsset,
  isUnchanged,
  type AssetFormState,
} from './assetEdit';
import { SummaryTab } from './SummaryTab';
import { DetailsTab } from './DetailsTab';
import { StatusHistoryTab } from './StatusHistoryTab';
import { DocumentsTab } from './DocumentsTab';
import { buildAssetLabel } from './assetLabel';
import { StatusActions } from './StatusActions';

// S2 — the equipment detail screen (spec/cold-chain-equipment, ui-surface S2).
// One asset: its identity, its dates, where its stock goes, its condition and
// why, its specification and its paperwork — edited as ONE draft, saved
// together behind a confirmation.
//
// The whole draft is written on every save: four of the update's fields are
// not partial, so omitting one ERASES it (rules › editing an asset, OMS-REG-CCE-06.8).
// That obligation lives in assetEdit.buildUpdateInput; this screen's job is to
// seed the draft from the asset as loaded and hand the whole thing over.

type Tab = 'summary' | 'details' | 'statushistory' | 'documents' | 'log';

const EquipmentDetailView: Component = () => {
  const params = useParams<{ storeId: string; id: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  const [tab, setTab] = createSignal<Tab>('summary');
  const [form, setForm] = createSignal<AssetFormState>();
  const [saving, setSaving] = createSignal(false);
  const [confirmingSave, setConfirmingSave] = createSignal(false);
  const [confirmingDelete, setConfirmingDelete] = createSignal(false);
  // Recording an entry changes what the Status history tab should show without
  // changing anything the tab reads its filters from, so the tab is told
  // separately (OMS-REG-CCE-06.18).
  const [historyVersion, setHistoryVersion] = createSignal(0);
  const [printing, setPrinting] = createSignal(false);
  // The print outcome reported ON the control (ui-standards/controls § action
  // feedback): a label leaves the app, so nothing else on screen tells printed
  // from not. The flash reverts on its own timer; the failure detail is held
  // separately so its dialog stays open until the user closes it.
  const printFlash = createFlash<'done' | 'failed'>();
  const [printOutcome, setPrintOutcome] = createSignal<LabelPrintOutcome>();

  // Back to whichever list this asset was opened from — the two destinations
  // are the same tree, so the parent path is the one to return to.
  const listPath = () => location.pathname.replace(/\/[^/]+$/, '');

  const [data, { refetch }] = createResource(
    () => `${params.storeId}|${params.id}`,
    async () => {
      const result = await graphqlFetch(AssetById, {
        storeId: params.storeId,
        assetId: params.id,
      });
      if (result.kind !== 'success') return undefined;
      return result.data.assets.nodes[0];
    }
  );

  // Read through `gated`, never `.latest`: this screen's arrival is a first
  // pending read, and suspending it would blank the page
  // (kdd/solid-reactivity-pitfalls § no remounts).
  const asset = (): AssetDetailFragment | undefined => gated(data);
  const central = () => isCentralServer();

  const dirty = () => {
    const record = asset();
    const draft = form();
    if (!record || !draft) return false;
    return !isUnchanged(draft, record, params.storeId, central());
  };

  // Seed the draft once the asset lands, and re-seed on a re-read that has
  // nothing to overwrite.
  //
  // A re-read is NOT always a save: recording a status entry and uploading a
  // document both re-read the asset, and either can happen while the user has
  // unsaved edits open on another tab. Re-seeding there would discard them
  // silently — and `dirty()` would go false with them, so even the leave guard
  // would have nothing left to warn about. So an unsaved draft for the SAME
  // asset survives the re-read; a different asset always re-seeds, and after a
  // save the draft matches the record and the seed is a no-op anyway.
  let seededId: string | undefined;
  createEffect(() => {
    const record = asset();
    if (!record) return;
    // `untrack`: whether the draft is dirty decides nothing about WHEN this
    // effect runs — tracked, it would make the effect a listener of every
    // keystroke in the form.
    if (record.id === seededId && untrack(dirty)) return;
    seededId = record.id;
    setForm(formFromAsset(record, params.storeId, central()));
  });

  // Leaving with unsaved changes raises the app-wide discard prompt (OMS-REG-CCE-06.4) —
  // a route change, a tab switch, browser back, or a reload. Confirming
  // re-seeds the draft from the asset, so a "leave" that stays mounted really
  // discards.
  const leaveGuard = createConfirmOnLeave({
    isDirty: dirty,
    onDiscard: () => {
      const record = asset();
      if (record) setForm(formFromAsset(record, params.storeId, central()));
    },
  });

  const onChange = (patch: Partial<AssetFormState>) => {
    const draft = form();
    if (!draft) return;
    setForm({ ...draft, ...patch });
  };

  const save = async () => {
    const record = asset();
    const draft = form();
    if (!record || !draft || saving() || !dirty()) return;
    setSaving(true);
    const result = await graphqlFetch(UpdateAsset, {
      storeId: params.storeId,
      input: buildUpdateInput(draft, record.id),
    });
    setSaving(false);
    setConfirmingSave(false);
    // Every rejection this vertical can produce is untyped — the mutation's
    // declared error members are all unreachable, so a failure fails the whole
    // request and the global error path has already surfaced it (contract ›
    // the error union). Stay put so the draft isn't lost (OMS-REG-CCE-06.9).
    if (result.kind !== 'success') return;
    void refetch();
  };

  const remove = async () => {
    setSaving(true);
    const result = await graphqlFetch(DeleteAsset, {
      storeId: params.storeId,
      assetId: params.id,
    });
    setSaving(false);
    setConfirmingDelete(false);
    if (result.kind !== 'success') return;
    navigate(listPath());
  };

  // Editing, saving and deleting all need ASSET_MUTATE (rules ›
  // permissions). Without it the fields are closed and Delete and Save stay on
  // screen, disabled with this reason beside them (ui-standards/validation §
  // permission gating; the fields and Save OMS-REG-CCE-06.53, Delete
  // OMS-REG-CCE-07.23).
  const editReason = () =>
    hasPermission('ASSET_MUTATE')
      ? undefined
      : t('messages.edit-equipment-not-allowed');

  // Print the asset's label (ui-surface S2, OMS-REG-CCE-01.5). Not gated on a
  // configured printer: an unconfigured one is an outcome the dialog explains,
  // as it is for prescriptions (settings rules § Devices — label printer).
  const printLabel = async () => {
    const record = asset();
    if (!record || printing()) return;
    setPrinting(true);
    try {
      const outcome = await printLabels(
        PRINT_LABEL_ASSET_URL,
        buildAssetLabel(record, new Date())
      );
      const { flash } = printOutcomeReport(outcome);
      if (flash) printFlash.show(flash);
      setPrintOutcome(outcome);
    } finally {
      setPrinting(false);
    }
  };

  const tabs = (): TabDef[] => [
    { value: 'summary', label: t('label.summary') },
    { value: 'details', label: t('label.details') },
    { value: 'statushistory', label: t('label.statushistory') },
    { value: 'documents', label: t('label.documents') },
    { value: 'log', label: t('label.log') },
  ];

  return (
    <Show
      when={!data.loading || asset()}
      fallback={
        <Page
          header={
            <Header>
              <Breadcrumb crumbs={[{ label: t('equipment') }]} />
            </Header>
          }
        >
          <Spinner />
        </Page>
      }
    >
      <Show
        when={asset()}
        fallback={
          // The asset could not be found: a blocking alert whose only action
          // returns to the list (ui-surface S2).
          <Dialog
            open
            testId="asset-not-found"
            title={t('error.asset-not-found')}
            onClose={() => navigate(listPath())}
            actions={
              <Button
                variant="primary"
                // not-a-link: acknowledges the alert; the list is just where
                // that leaves you.
                onClick={() => navigate(listPath())}
              >
                {t('button.ok')}
              </Button>
            }
          >
            {t('messages.click-to-return-to-assets')}
          </Dialog>
        }
      >
        {record => (
          <Tabs value={tab()} onValueChange={value => setTab(value as Tab)}>
            <Page
              fillBody
              header={
                <Header>
                  <Breadcrumb
                    crumbs={[
                      { label: t('equipment'), to: listPath() },
                      { label: record().assetNumber ?? '' },
                    ]}
                  />
                  <HeaderButtons>
                    <StatusActions
                      storeId={params.storeId}
                      assetId={record().id}
                      isColdRoom={isColdRoom(record().assetCategory?.id)}
                      // The asset's own read carries the new functional status
                      // and, for a mapping, its recomputed mapping dates; the
                      // bump carries the entry to the history tab.
                      onRecorded={() => {
                        void refetch();
                        setHistoryVersion(version => version + 1);
                      }}
                    />
                    <Button
                      variant="secondary"
                      icon={
                        printFlash.value() === 'done' ? (
                          <CheckIcon />
                        ) : printFlash.value() === 'failed' ? (
                          <AlertCircleIcon />
                        ) : (
                          <PrinterIcon />
                        )
                      }
                      loading={printing()}
                      onClick={() => void printLabel()}
                      data-testid="print-label-button"
                    >
                      {printFlash.value() === 'done'
                        ? t('message.print-success')
                        : printFlash.value() === 'failed'
                          ? t('message.print-failed')
                          : t('button.print-asset-label')}
                    </Button>
                  </HeaderButtons>
                  {/* The catalogue item's identity — absent for a non-catalogue
                    asset, which has none (ui-surface S2) — and, without the
                    asset change permission, the read-only notice: the page's
                    fields, Save, Delete and documents are all closed, so it
                    says why once, at the top (ui-standards/validation §
                    permission gating; OMS-REG-CCE-06.53). */}
                  <Show when={record().catalogueItem || editReason()}>
                    <HeaderToolbar
                      alert={
                        <Show when={editReason()}>
                          {reason => (
                            <Alert
                              severity="info"
                              compact
                              testId="no-edit-permission-notice"
                            >
                              {reason()}
                            </Alert>
                          )}
                        </Show>
                      }
                    >
                      <Show when={record().catalogueItem}>
                        {item => (
                          <>
                            <LabelledValue
                              size="small"
                              layout="inline"
                              label={t('label.manufacturer')}
                            >
                              {item().manufacturer ?? ''}
                            </LabelledValue>
                            <LabelledValue
                              size="small"
                              layout="inline"
                              label={t('label.model')}
                            >
                              {item().model}
                            </LabelledValue>
                          </>
                        )}
                      </Show>
                    </HeaderToolbar>
                  </Show>
                  {/* The tab strip claims the header's BOTTOM EDGE — a TabList as
                    the Header's last child (src/ui/CLAUDE.md), which is why
                    <Tabs> wraps the whole Page rather than sitting in its
                    body. */}
                  <TabList tabs={tabs()} />
                </Header>
              }
              contentFooter={
                <ContentFooter>
                  <ContentFooterActions>
                    <Button
                      variant="secondary"
                      icon={<XCircleIcon />}
                      data-testid="close-button"
                      // not-a-link: Close is an action on this screen, not a
                      // destination to open in a new tab.
                      onClick={() => navigate(listPath())}
                    >
                      {t('button.close')}
                    </Button>
                    <Button
                      variant="danger"
                      icon={<TrashIcon />}
                      data-testid="delete-button"
                      disabled={!!editReason()}
                      disabledReason={editReason()}
                      onClick={() => setConfirmingDelete(true)}
                    >
                      {t('button.delete')}
                    </Button>
                    {/* Inert until the draft differs from the asset as loaded,
                      so an opened-and-closed screen cannot write
                      (OMS-REG-CCE-06.1/.2). */}
                    <Button
                      variant="primary"
                      data-testid="save-button"
                      disabledReason={editReason()}
                      loading={saving()}
                      disabled={!dirty() || saving() || !!editReason()}
                      onClick={() => setConfirmingSave(true)}
                    >
                      {t('button.save')}
                    </Button>
                  </ContentFooterActions>
                </ContentFooter>
              }
            >
              <TabPanel value="summary">
                <Show when={form()}>
                  {draft => (
                    <SummaryTab
                      storeId={params.storeId}
                      asset={record()}
                      form={draft()}
                      onChange={onChange}
                      isCentral={central()}
                      disabled={saving() || editReason() !== undefined}
                    />
                  )}
                </Show>
              </TabPanel>
              <TabPanel value="details">
                <Show when={form()}>
                  {draft => (
                    <DetailsTab
                      asset={record()}
                      form={draft()}
                      onChange={onChange}
                      disabled={saving() || editReason() !== undefined}
                    />
                  )}
                </Show>
              </TabPanel>
              <TabPanel value="statushistory">
                <StatusHistoryTab
                  storeId={params.storeId}
                  assetId={record().id}
                  isColdRoom={isColdRoom(record().assetCategory?.id)}
                  refreshVersion={historyVersion()}
                />
              </TabPanel>
              <TabPanel value="documents">
                <DocumentsTab
                  asset={record()}
                  editReason={editReason()}
                  onChanged={() => void refetch()}
                />
              </TabPanel>
              <TabPanel value="log">
                {/* Oldest first (OMS-REG-CCE-06.48): the trail reads as the story of
                    what happened to the machine in the order it happened. The
                    panel's default is newest-first — the four other verticals
                    whose spec mandates this order pass the same prop. */}
                <ActivityLogPanel
                  storeId={params.storeId}
                  recordId={record().id}
                  order="oldest-first"
                />
              </TabPanel>

              {/* S7 — the save confirmation. Nothing is written until it is
                accepted (OMS-REG-CCE-06.3). */}
              <ConfirmDialog
                open={confirmingSave()}
                onClose={() => setConfirmingSave(false)}
                title={t('heading.are-you-sure')}
                message={t('messages.confirm-save-generic')}
                onConfirm={() => void save()}
              />
              {/* The app-wide unsaved-changes prompt, not one of this
                vertical's (OMS-REG-CCE-06.4). */}
              <ConfirmDialog
                open={leaveGuard.open()}
                title={t('heading.are-you-sure')}
                message={t('messages.discard-changes')}
                confirmLabel={t('button.discard')}
                onConfirm={leaveGuard.confirm}
                onClose={leaveGuard.cancel}
              />
              {/* S7 — the delete confirmation. Its wording says the asset is
                permanently removed; deleting is a WITHDRAWAL and an edit brings
                it back (rules › deletion) — the copy is cited as found. */}
              <ConfirmDialog
                open={confirmingDelete()}
                onClose={() => setConfirmingDelete(false)}
                title={t('heading.are-you-sure')}
                confirmVariant="danger"
                message={t('messages.confirm-delete-assets_one', { count: 1 })}
                onConfirm={() => void remove()}
              />
              {/* The other half of the print report — see printLabel. */}
              <LabelPrintOutcomeDialog
                outcome={printOutcome()}
                onClose={() => setPrintOutcome(undefined)}
              />
            </Page>
          </Tabs>
        )}
      </Show>
    </Show>
  );
};

export default EquipmentDetailView;
