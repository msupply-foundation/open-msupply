import {
  For,
  Match,
  mergeProps,
  onMount,
  Show,
  Switch,
  type Component,
} from 'solid-js';
import { t, tPlural } from '@/intl';
import { saveBlob, type SaveBlobResult } from '@/platform/openDocument';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { ErrorDetails } from '@/ui/elements/feedback/ErrorDetails';
import { UploadZone } from '@/ui/elements/inputs/UploadZone';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import { getNumberCell, getTextCell } from '@/ui/elements/table/tableHelpers';
import { Text } from '@/ui/elements/typography/Text';
import { ExportIcon } from '@/ui/icons';
import { Stack } from '@/ui/layout/Stack/Stack';
import { remToPx } from '@/ui/utils/rem';
import {
  blockedMessage,
  checkTexts,
  hasIssues,
  IMPORT_ACCEPT,
  issuesCsv,
  problemCount,
  rowTone,
  type ReviewRow,
} from './importItems';
import {
  createFileDownload,
  downloadIcon,
  downloadLabel,
} from '@/domain/reportFiles/fileDownload';
import { createImportWindow, type ImportWindowOptions } from './importWindow';
import { useWindowSaves } from '../procurement/frame/windowSaves';
import styles from './ImportItemsWindow.module.css';

export interface ImportItemsWindowProps extends ImportWindowOptions {
  /** Downloads the blank template, resolving to whether it saved. */
  downloadTemplate: () => Promise<SaveBlobResult>;
  /** A file dropped on the empty Items page: read as the window opens. */
  file?: File;
  onClose: () => void;
}

/**
 * The Import items window (spec/procurement/items ui-surface I3): upload a
 * file, review its rows with their problems and flags, and add them as lines,
 * all or none. The rows are checked (importItems.ts) before anything is sent;
 * the window's state is importWindow.ts's.
 */
export const ImportItemsWindow: Component<ImportItemsWindowProps> = props => {
  const options = mergeProps(props, { track: useWindowSaves('items:import') });
  const state = createImportWindow(options);
  const { step, rows, summary, refusalOf } = state;
  onMount(() => {
    if (props.file) void state.upload(props.file);
  });
  const template = createFileDownload();

  const refusal = () => {
    const notice = state.notice();
    return notice.kind === 'refused' ? notice : undefined;
  };

  // Says whether the file was saved, as Download the template does.
  const issues = createFileDownload();
  const exportIssues = () =>
    void issues.run(() =>
      saveBlob(
        new Blob([issuesCsv(rows())], { type: 'text/csv;charset=utf-8;' }),
        `${t('filename.tender-items-import-issues')}.csv`
      )
    );

  const columns: Column<ReviewRow, never>[] = [
    {
      c: { key: 'row' },
      header: () => t('tender.items.import-row'),
      ...getNumberCell(),
      size: remToPx(5),
    },
    {
      c: { key: 'itemCode' },
      header: () => t('label.code'),
      ...getTextCell({ mono: true }),
      size: remToPx(8),
    },
    {
      c: {
        accessor: row => row.item?.name ?? row.fileName,
        id: 'itemName',
      },
      header: () => t('label.item-name'),
      ...getTextCell({ headerPosition: 'primary', wrapLines: 2 }),
      cell: info => {
        const row = info.row.original;
        return (
          <Show
            when={row.item}
            fallback={<span class={styles.fileName}>{row.fileName}</span>}
          >
            {item => <span>{item().name}</span>}
          </Show>
        );
      },
      size: remToPx(18),
    },
    {
      c: { key: 'packSize' },
      header: () => t('label.pack-size'),
      ...getNumberCell(),
      size: remToPx(7),
    },
    {
      c: { key: 'numberOfPacks' },
      header: () => t('tender.items.packs'),
      ...getNumberCell(),
      size: remToPx(7),
    },
    {
      c: { key: 'totalQuantity' },
      header: () => t('label.total-units'),
      ...getNumberCell(),
      size: remToPx(8),
    },
    {
      c: {
        accessor: row => checkTexts(row, refusalOf(row)).join(' '),
        id: 'check',
      },
      header: () => t('tender.items.import-check'),
      ...getTextCell(),
      cell: info => (
        <Stack gap="sm">
          <For
            each={checkTexts(info.row.original, refusalOf(info.row.original))}
          >
            {text => <span>{text}</span>}
          </For>
        </Stack>
      ),
      size: remToPx(18),
    },
  ];

  return (
    <Dialog
      open
      onClose={props.onClose}
      title={t('tender.items.import-title')}
      width="wide"
      testId="tender-items-import-window"
      dismissable={!state.busy()}
      holdHeight={state.busy()}
      actionsLead={
        <Show when={step() === 'review' && hasIssues(rows())}>
          <Button
            variant="secondary"
            icon={downloadIcon(issues.outcome(), () => (
              <ExportIcon />
            ))}
            aria-live="polite"
            loading={issues.busy()}
            data-testid="dialog-button-export"
            onClick={exportIssues}
          >
            {downloadLabel(issues.outcome(), t('tender.items.export-issues'))}
          </Button>
        </Show>
      }
      actions={
        <>
          <Show
            when={step() === 'review'}
            fallback={
              <CancelButton
                data-testid="dialog-button-cancel"
                onClick={props.onClose}
              />
            }
          >
            <Button
              variant="secondary"
              data-testid="dialog-button-back"
              disabled={state.busy()}
              onClick={state.back}
            >
              {t('button.back')}
            </Button>
          </Show>
          <Button
            variant="primary"
            confirms="plain"
            data-testid="dialog-button-ok"
            disabled={!state.addable()}
            loading={state.busy()}
            onClick={() => void state.add()}
          >
            {step() === 'review'
              ? tPlural('tender.items.add-n-items', rows().length)
              : t('tender.items.add-items')}
          </Button>
        </>
      }
    >
      <Show
        when={step() === 'review'}
        fallback={
          <Stack gap="md">
            <Text>
              {t('tender.items.import-explanation')}{' '}
              <Button
                variant="ghost"
                icon={downloadIcon(template.outcome())}
                aria-live="polite"
                loading={template.busy()}
                data-testid="tender-items-import-template"
                onClick={() => void template.run(props.downloadTemplate)}
              >
                {downloadLabel(
                  template.outcome(),
                  t('tender.items.download-the-template')
                )}
              </Button>
            </Text>
            <Show when={template.failure()}>
              {message => (
                <Alert
                  severity="error"
                  compact
                  testId="tender-items-import-template-failed"
                >
                  {t('messages.cannot-save-file')}
                  <ErrorDetails detail={message()} />
                </Alert>
              )}
            </Show>
            <UploadZone
              accept={IMPORT_ACCEPT}
              multiple={false}
              disabled={state.reading()}
              inputTestId="import-file-input"
              onFiles={files => files[0] && void state.upload(files[0])}
              onRejected={rejections =>
                rejections[0] && state.unreadable(rejections[0].file.name)
              }
            />
            <Show when={state.uploadError()}>
              {message => (
                <Alert severity="error" testId="import-upload-error">
                  {message()}
                </Alert>
              )}
            </Show>
          </Stack>
        }
      >
        <Stack gap="md">
          <Switch
            fallback={
              <Alert severity="success" testId="tender-items-import-review">
                <Text>
                  {tPlural('tender.items.import-ready', summary().rows, {
                    file: state.fileName(),
                  })}
                </Text>
                <Show when={summary().differ > 0}>
                  <Text>
                    {tPlural('tender.items.import-differ', summary().differ)}
                  </Text>
                </Show>
              </Alert>
            }
          >
            <Match when={state.notice().kind === 'blocked'}>
              <Alert severity="error" testId="tender-items-import-review">
                <Text>{blockedMessage(state.fileName(), summary())}</Text>
                <For each={summary().problems}>
                  {entry => <Text>{problemCount(entry)}</Text>}
                </For>
                <Text>{t('tender.items.import-fix-and-upload')}</Text>
              </Alert>
            </Match>
            <Match when={refusal()}>
              {notice => (
                <Alert severity="error" testId="tender-items-import-review">
                  <Text>{notice().message}</Text>
                  <Show when={notice().fixFile}>
                    <Text>{t('tender.items.import-fix-and-upload')}</Text>
                  </Show>
                </Alert>
              )}
            </Match>
          </Switch>
          <Show when={issues.failure()}>
            {message => (
              <Alert
                severity="error"
                compact
                testId="tender-items-import-issues-failed"
              >
                {t('messages.cannot-save-file')}
                <ErrorDetails detail={message()} />
              </Alert>
            )}
          </Show>
          <DataTable
            columns={columns}
            rows={rows()}
            rowKey={row => row.id}
            showFullScreen={false}
            rowTint={row => rowTone(row, refusalOf(row) !== undefined)}
            cardTone={row => rowTone(row, refusalOf(row) !== undefined)}
            emptyMessage=""
          />
        </Stack>
      </Show>
    </Dialog>
  );
};
