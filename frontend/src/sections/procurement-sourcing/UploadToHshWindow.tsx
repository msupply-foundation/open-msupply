import { createSignal, For, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { Divider } from '@/ui/elements/display/Divider';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { ErrorDetails } from '@/ui/elements/feedback/ErrorDetails';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { Text } from '@/ui/elements/typography/Text';
import { Stack } from '@/ui/layout/Stack/Stack';
import { UploadIcon } from '@/ui/icons';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import type { Incoterm } from '../procurement-plan/planDetails';
import {
  afterUpload,
  blockerText,
  canPressUpload,
  hshUploadProgress,
  uploadBlockers,
  uploadedNotice,
  uploadResult,
  uploadSummary,
  type UploadBlocker,
  type UploadFact,
  type UploadOutcome,
} from './hsh';
import { UploadTenderToHsh } from './tenderHsh.generated';

/** Each blocker once, whether the window or the server found it. */
const distinct = (blockers: UploadBlocker[]): UploadBlocker[] => {
  const seen = new Set<string>();
  return blockers.filter(blocker => {
    const key = blockerText(blocker);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** One of the window's two short lists: a small heading, label-value rows. */
const FactGroup = (props: { heading: string; facts: UploadFact[] }) => (
  <Stack gap="sm">
    <Text variant="subtitle" as="h3">
      {props.heading}
    </Text>
    <For each={props.facts}>
      {fact => (
        <LabelledValue
          layout="inline"
          label={fact.label}
          data-testid={fact.testId}
        >
          {fact.value}
        </LabelledValue>
      )}
    </For>
  </Stack>
);

/**
 * The Upload to Health Supply Hub window (spec/procurement/hsh ui-surface
 * H3), laid out as the tenders prototype's: what is sent and what suppliers
 * see, as two short labelled lists, then the next step, inviting suppliers on
 * HSH. Uploading publishes the tender there too. Each thing that stops the
 * upload is listed under them, with Upload disabled. While uploading it can't
 * be closed. A failure shows the reason with HSH's own words, and Upload stays
 * available to carry on; so does a publish that failed after every part was
 * sent. Success closes it, leaves the success message at the top of the page
 * and re-reads the tender, which is now Advertised.
 *
 * What stops the upload is worked out from what the Source tab has read; the
 * server checks each again, and anything it finds is shown the same way.
 */
export const UploadToHshWindow: Component<{
  hshConnected: boolean;
  lineCount: number | undefined;
  documentCount: number | undefined;
  incoterm: Incoterm | null | undefined;
  onClose: () => void;
}> = props => {
  const page = useTenderPage();
  const [uploading, setUploading] = createSignal(false);
  const [outcome, setOutcome] = createSignal<UploadOutcome>();

  const blockers = (): UploadBlocker[] => {
    const tender = page.tender();
    const found = outcome();
    return distinct([
      ...(tender
        ? uploadBlockers({
            route: tender.advertisingRoute,
            hshConnected: props.hshConnected,
            responseDeadline: tender.responseDeadlineDatetime,
            upload: hshUploadProgress(tender),
            now: new Date(),
          })
        : []),
      ...(found?.kind === 'blocked' ? found.blockers : []),
    ]);
  };
  const failure = () => {
    const found = outcome();
    return found?.kind === 'failed' || found?.kind === 'not-published'
      ? found
      : undefined;
  };
  const refusal = () => {
    const found = outcome();
    return found?.kind === 'refused' ? found : undefined;
  };
  // Stopped after the tender request reached HSH: says what got through
  const stoppedPartWay = () => {
    const found = outcome();
    return found?.kind === 'stopped-part-way' ? found : undefined;
  };

  const upload = async () => {
    if (!canPressUpload(blockers(), uploading())) return;
    setUploading(true);
    setOutcome(undefined);
    const answer = uploadResult(
      await graphqlFetch(
        UploadTenderToHsh,
        { storeId: page.storeId, input: { id: page.tenderId } },
        { returnGraphqlErrors: true }
      )
    );
    setUploading(false);
    const next = afterUpload(answer);
    if (next.notice) page.setNotice(uploadedNotice());
    if (next.reread) page.refetch();
    if (next.close) props.onClose();
    else setOutcome(answer);
  };

  const summary = () => {
    const tender = page.tender();
    return tender
      ? uploadSummary(
          tender,
          { lines: props.lineCount, documents: props.documentCount },
          props.incoterm
        )
      : undefined;
  };

  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissable={!uploading()}
      widthRem={34}
      title={t('tender.sourcing.upload-window-title')}
      testId="tender-upload-window"
      actions={
        <>
          <CancelButton
            data-testid="dialog-button-cancel"
            disabled={uploading()}
            onClick={props.onClose}
          />
          <Button
            variant="primary"
            confirms="plain"
            icon={<UploadIcon />}
            data-testid="dialog-button-ok"
            disabled={!canPressUpload(blockers(), uploading())}
            loading={uploading()}
            onClick={() => void upload()}
          >
            {t('tender.sourcing.upload-to-hsh')}
          </Button>
        </>
      }
    >
      <Stack gap="md">
        <Show when={summary()}>
          {lists => (
            <Stack gap="lg" data-testid="tender-upload-summary">
              <FactGroup
                heading={t('tender.sourcing.upload-what-is-sent')}
                facts={lists().sent}
              />
              <FactGroup
                heading={t('tender.sourcing.upload-what-suppliers-see')}
                facts={lists().seen}
              />
            </Stack>
          )}
        </Show>
        <Divider />
        <Text data-testid="tender-upload-notice">
          {t('tender.sourcing.upload-next')}
        </Text>
        <For each={blockers()}>
          {blocker => (
            <Alert severity="error" testId="tender-upload-blocked">
              {blockerText(blocker)}
            </Alert>
          )}
        </For>
        <Show when={uploading()}>
          <Text data-testid="tender-upload-busy">
            {t('tender.sourcing.uploading')}
          </Text>
        </Show>
        <Show when={failure()}>
          {failed => (
            <Alert severity="error" testId="tender-upload-error">
              <Stack gap="sm">
                <Text as="span">{failed().reason}</Text>
                <ErrorDetails detail={failed().hshWords} />
                <Text as="span">
                  {failed().kind === 'not-published'
                    ? t('tender.sourcing.upload-publish-again')
                    : t('tender.sourcing.upload-again')}
                </Text>
              </Stack>
            </Alert>
          )}
        </Show>
        <Show when={stoppedPartWay()}>
          {stopped => (
            <Alert severity="error" testId="tender-upload-error">
              <Stack gap="sm">
                <Text as="span">{stopped().message}</Text>
                <ErrorDetails detail={stopped().hshWords} />
                <Text as="span">
                  {t('tender.sourcing.hsh-part-way-send-rest')}
                </Text>
              </Stack>
            </Alert>
          )}
        </Show>
        <Show when={refusal()}>
          {refused => (
            <Alert severity="error" testId="tender-upload-error">
              <Stack gap="sm">
                <Text as="span">{refused().message}</Text>
                <Show when={refused().detail}>
                  {detail => <ErrorDetails detail={detail()} />}
                </Show>
              </Stack>
            </Alert>
          )}
        </Show>
      </Stack>
    </Dialog>
  );
};
