import {
  children,
  createResource,
  createSignal,
  Show,
  type Component,
  type JSX,
} from 'solid-js';
import { gated } from '../../api/gated';
import { t, type LocaleKey } from '../../intl';
import { Dialog } from '../../ui/elements/feedback/Dialog';
import { createFocusTarget } from '../../ui/utils/createFocusTarget';
import { Alert } from '../../ui/elements/feedback/Alert';
import { ErrorDetails } from '../../ui/elements/feedback/ErrorDetails';
import { Stack } from '../../ui/layout/Stack/Stack';
import { Button } from '../../ui/elements/buttons/Button';
import { SplitButton } from '../../ui/elements/buttons/SplitButton';
import { Combobox } from '../../ui/elements/selectors/Combobox';
import { Spinner } from '../../ui/elements/feedback/Spinner';
import { DownloadIcon, PrinterIcon, XCircleIcon } from '../../ui/icons';
import { fetchReportFile, type GenerateResult } from '../reportFiles';
import { isAndroid } from '../../platform';
import { printBlob, saveBlob } from '../../platform/openDocument';
import { ArgumentsModal } from '../json-forms/ArgumentsModal';
import { timezoneArgument } from '../json-forms/schema';
import { reportChoices, type Report } from './reportsResource';
import type { ReportContext, ReportsExtraFilter } from './reportsResource';
import {
  generateReport,
  type PrintFormat,
  type ReportSort,
} from './generateReport';
import { reportLabel } from './reportLabel';

// S4 — the record-screen report selector (spec/reports S4). The reports
// vertical OWNS this dialog; host verticals (stocktakes, …) only render the
// trigger and pass their context + record id + current sort (spec: "their
// surfaces name the trigger, this vertical owns the dialog").
//
// Flow: list the context's reports → the user picks one and a format (Print,
// or the Download split button's PDF / Excel, all disabled until a report is
// selected; PDF is not offered on Android) → if the report declares an argument
// schema, S3 (ArgumentsModal) collects filters first → generate → fetch the
// file handle → print (HTML, hidden-iframe window.print, desktop) or download
// (Excel/PDF). Errors show INLINE in the dialog body (spec/reports S5 — never
// a toast).
//
// The trigger button lives with the host vertical; this component is the dialog
// body + its own phase state, mounted only while open (like the action modals,
// kdd/action-modal) so each open starts fresh.

export interface SelectReportModalProps {
  context: ReportContext;
  /**
   * The host vertical's extra narrowing of the listed reports — e.g. internal
   * orders excludes sub-contexted (program R&R) forms
   * (spec/internal-orders contract › printing).
   */
  extraFilter?: ReportsExtraFilter;
  /** The record the reports render against (e.g. the stocktake id). */
  dataId: string;
  /** The host table's current sort, passed through to generation. */
  sort?: ReportSort;
  /**
   * Host-seeded generation arguments, merged into every generation beneath the
   * report form's own values (a form arg wins on key collision). Lets a record
   * screen seed context its templates need but no form collects — e.g. an
   * indicator internal order's program / period / customer identity
   * (spec/internal-orders rules § printing).
   */
  seedArgs?: Record<string, unknown>;
  /**
   * The host's own downloads, beneath the form picker (spec/reports S4): a
   * file of the record that isn't one of its reports, such as a tender's
   * items list. Each closes nothing; it downloads and the dialog stays.
   */
  extra?: JSX.Element;
  onClose: () => void;
}

export const SelectReportModal: Component<SelectReportModalProps> = props => {
  // The form picker is this dialog's only control, so the dialog opens on
  // it (ui-standards › accessibility › keyboard).
  const picker = createFocusTarget();

  // The context's reports, fetched once when the dialog opens (the component is
  // mounted only while open). `gated` read so the dialog shows its own spinner
  // rather than tripping an outer Suspense boundary
  // (kdd/solid-reactivity-pitfalls).
  //
  // Without the report permission the list is never read, and the picker says
  // why it is empty (OMS-REG-RPT-12.6).
  const [reports] = createResource(
    () => props.context,
    context => reportChoices(context, props.extraFilter)
  );
  const choices = () => gated(reports);
  const options = () => {
    const c = choices();
    return c?.kind === 'listed' ? c.reports : [];
  };

  const [selected, setSelected] = createSignal<Report | null>(null);
  // 'idle' → the pick/format row; 'generating' → blocking spinner + disabled
  // actions; 'error' → an inline banner, actions re-enabled to retry.
  const [phase, setPhase] = createSignal<'idle' | 'generating' | 'error'>(
    'idle'
  );
  // The banner's headline key plus the underlying fault behind it — the
  // server's own description, the failing data query's errors, or the
  // platform's delivery message — shown in a disclosure
  // (ui-standards/controls § action feedback: the user is the only route by
  // which this gets reported). A fault with no description of its own shows the
  // headline alone.
  const [error, setError] = createSignal<{ key: LocaleKey; detail?: string }>();
  const fail = (key: LocaleKey, detail?: string): void => {
    setError({ key, detail });
    setPhase('error');
  };
  // When the picked report has an argument schema, we hold the chosen format
  // while the ArgumentsModal (S3) collects filters, then resume generation.
  const [pendingFormat, setPendingFormat] = createSignal<PrintFormat | null>(
    null
  );

  // Deliver a generated file: fetch the handle, then print (HTML) or download
  // (Excel/PDF). fetchReportFile never throws — an error resolves to the inline
  // banner (spec/reports S5). Every generation fault surfaces there too, typed
  // (`dataError`) or not (`error` — e.g. a PDF render on a server with no
  // Chrome binary): the dialog stays open with the message, because the screen
  // behind it is healthy and the global modal's Reload/Home would only
  // re-run the same failure or lose the user's place (OMS-REG-RPT-09.10). A
  // `failed` result is a request that never completed — already on the global
  // modal — so we just drop back to idle. The format carries the user's INTENT
  // (HTML = print, Excel and PDF = keep) and delivery forks on it; each arm's
  // platform difference belongs to the capability wrapper, not here. Await the
  // delivery: a failure keeps the dialog up with the inline error rather than
  // closing as if it worked.
  const deliver = async (
    result: GenerateResult,
    format: PrintFormat
  ): Promise<void> => {
    if (result.kind === 'dataError') {
      return fail(
        'error.failed-to-generate-report',
        JSON.stringify(result.errors, null, 2)
      );
    }
    if (result.kind === 'error') {
      return fail('error.failed-to-generate-report', result.message);
    }
    // `failed` is already on the global modal; `aborted` was cancelled on
    // purpose. Neither is the dialog's to describe, so both just release the
    // busy state. (This dialog passes no signal today — it cannot be dismissed
    // mid-generation — so `aborted` is unreachable; handled so that adding
    // cancellation here stays a safe change.)
    if (result.kind === 'failed' || result.kind === 'aborted') {
      setPhase('idle');
      return;
    }
    const file = await fetchReportFile(result.fileId);
    if (file.kind !== 'success') {
      return fail('error.failed-to-generate-report', file.message);
    }
    // Print: system print dialog on the web, the OS print service on Android.
    // Export/download: the user picks the destination (browser download on
    // web, the OS save picker on Android).
    const delivered =
      format === 'HTML'
        ? await printBlob(file.blob, file.filename)
        : await saveBlob(file.blob, file.filename);
    if (!delivered.ok) {
      // Print and save report their own platform message; `messages.cannot-
      // save-file` is the keep intent's headline, printing keeps its own.
      return fail(
        format === 'HTML'
          ? 'messages.error-printing-report'
          : 'messages.cannot-save-file',
        delivered.message
      );
    }
    props.onClose();
  };

  const runGenerate = async (
    format: PrintFormat,
    args?: Record<string, unknown>
  ): Promise<void> => {
    const report = selected();
    if (!report) return;
    setPhase('generating');
    // The user's timezone travels even when the report has no argument form —
    // shipped templates read `arguments.timezone` unconditionally, and the
    // captured client sends `{ timezone }` alone on this path
    // (OMS-REG-RPT-10.21). Form args, when present, already contain it and win
    // on key collision.
    const result = await generateReport({
      reportId: report.id,
      dataId: props.dataId,
      format,
      args: { ...timezoneArgument(), ...props.seedArgs, ...args },
      sort: props.sort,
    });
    await deliver(result, format);
  };

  // A format button: if the report declares filters, open S3 first (holding the
  // format); otherwise generate straight away.
  const onFormat = (format: PrintFormat): void => {
    const report = selected();
    if (!report) return;
    if (report.argumentSchema) {
      setPendingFormat(format);
      return;
    }
    void runGenerate(format);
  };

  // Read to test and to render, so resolved once (kdd/solid-reactivity-
  // pitfalls §3).
  const extra = children(() => props.extra);

  const busy = () => phase() === 'generating';
  const disabled = () => !selected() || busy();

  return (
    <>
      <Dialog
        open
        testId="select-report-modal"
        initialFocus={picker}
        // Blocking while generating — no Escape exit mid-flight.
        dismissable={!busy()}
        onClose={props.onClose}
        icon={<PrinterIcon />}
        title={t('title.select-a-form')}
        widthRem={40}
        /*
         * No submit key (spec/keyboard KB-E2's opt-out). The footer offers
         * three FORMATS, not a confirm and its alternatives — Excel, Print and
         * PDF are equal choices, so there is no action Enter could mean.
         * Cancel still claims its role below, for the Escape badge and the
         * palette entry.
         */
        enterConfirms={false}
        actions={
          <>
            <Button
              variant="secondary"
              icon={<XCircleIcon />}
              confirms="cancel"
              disabled={busy()}
              onClick={props.onClose}
            >
              {t('button.cancel')}
            </Button>
            <Button
              variant="secondary"
              icon={<PrinterIcon />}
              disabled={disabled()}
              data-testid="report-format-HTML"
              onClick={() => onFormat('HTML')}
            >
              {t('button.print')}
            </Button>
            {/* One Download control for the two file formats (spec/reports
                S4), the dialog's one filled action and last in the row
                (ui-standards › footer button identity). A split button: the
                main half downloads a PDF and the menu offers PDF or Excel,
                so the dialog never shows two Download buttons. Download PDF
                is not offered on Android: the server renders PDFs by driving
                headless Chrome, and a tablet server has no Chrome executable
                to launch, so the format can only ever fail there. That
                leaves Excel alone, as a plain button. */}
            <Show
              when={!isAndroid()}
              fallback={
                <Button
                  variant="primary"
                  icon={<DownloadIcon />}
                  disabled={disabled()}
                  data-testid="report-download-main"
                  onClick={() => onFormat('EXCEL')}
                >
                  {t('button.download-excel')}
                </Button>
              }
            >
              <SplitButton
                variant="primary"
                icon={<DownloadIcon />}
                options={[
                  { value: 'PDF', label: t('button.download-pdf') },
                  { value: 'EXCEL', label: t('button.download-excel') },
                ]}
                disabled={disabled()}
                menuLabel={t('button.download')}
                testId="report-download"
                onAction={value =>
                  onFormat(value === 'EXCEL' ? 'EXCEL' : 'PDF')
                }
              />
            </Show>
          </>
        }
      >
        <Show when={!reports.loading} fallback={<Spinner center />}>
          <Show
            when={options().length > 0}
            fallback={
              <div data-testid="report-no-forms">
                {t(
                  choices()?.kind === 'forbidden'
                    ? 'messages.view-reports-not-allowed'
                    : 'error.no-forms-available'
                )}
              </div>
            }
          >
            <Combobox
              label={t('title.select-a-form')}
              hideLabel
              focusTarget={picker}
              // The dialog opens on the picker; its listbox waits for the
              // user, so it doesn't cover the dialog's buttons on arrival.
              openOnFocus={false}
              inputTestId="report-select-input"
              items={options()}
              itemToString={reportLabel}
              itemToValue={report => report.id}
              value={selected()?.id}
              onChange={report => setSelected(report)}
              disabled={busy()}
            />
          </Show>
          {/* The fault stays here, at the control the user clicked, with the
              dialog open and the actions live to retry (spec/reports S5). */}
          <Show when={phase() === 'error' ? error() : undefined}>
            {shown => (
              <Alert severity="error" testId="report-error">
                <Stack gap="sm">
                  <span>{t(shown().key)}</span>
                  <Show when={shown().detail}>
                    {detail => (
                      <ErrorDetails
                        detail={detail()}
                        summaryLabel={t('label.click-to-view')}
                      />
                    )}
                  </Show>
                </Stack>
              </Alert>
            )}
          </Show>
          <Show when={extra()}>
            <div data-testid="report-extra">{extra()}</div>
          </Show>
          <Show when={busy()}>
            <Spinner center />
          </Show>
        </Show>
      </Dialog>

      {/* S3 — argument entry, when the picked report declares filters. Opens
          over this dialog; OK resumes generation with the entered args, Cancel
          drops the pending format and returns to the pick row. */}
      <ArgumentsModal
        report={selected() ?? { argumentSchema: null }}
        open={pendingFormat() !== null}
        onClose={() => setPendingFormat(null)}
        onSubmit={args => {
          const format = pendingFormat();
          setPendingFormat(null);
          if (format) void runGenerate(format, args);
        }}
      />
    </>
  );
};
