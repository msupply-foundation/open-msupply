import { createSignal, For, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Divider } from '@/ui/elements/display/Divider';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { ErrorDetails } from '@/ui/elements/feedback/ErrorDetails';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { Text } from '@/ui/elements/typography/Text';
import { Stack } from '@/ui/layout/Stack/Stack';
import { UploadIcon } from '@/ui/icons';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import type { Incoterm } from '../procurement-plan/planDetails';
import {
  blockerText,
  canPressUpload,
  isUploadedToHsh,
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
            uploaded: isUploadedToHsh(tender),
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
    return found?.kind === 'refused' ? found.message : undefined;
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
    if (answer.kind === 'uploaded') {
      page.setNotice(uploadedNotice());
      page.refetch();
      props.onClose();
    } else if (answer.kind === 'already') {
      page.refetch();
      props.onClose();
    } else {
      // Every part reached HSH: the tender is uploaded now, still to publish
      if (answer.kind === 'not-published') page.refetch();
      setOutcome(answer);
    }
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

  const facts = (rows: UploadFact[]) => (
    <Stack gap="sm">
      <For each={rows}>
        {row => (
          <LabelledValue
            layout="inline"
            label={row.label}
            data-testid={row.testId}
          >
            {row.value}
          </LabelledValue>
        )}
      </For>
    </Stack>
  );

  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissable={!uploading()}
      width="form"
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
            <Stack gap="md" data-testid="tender-upload-summary">
              <Stack gap="sm">
                <Text variant="subtitle" as="h3">
                  {t('tender.sourcing.upload-what-is-sent')}
                </Text>
                {facts(lists().sent)}
              </Stack>
              <Stack gap="sm">
                <Text variant="subtitle" as="h3">
                  {t('tender.sourcing.upload-what-suppliers-see')}
                </Text>
                {facts(lists().seen)}
              </Stack>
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
              <div>{failed().reason}</div>
              <ErrorDetails detail={failed().hshWords} />
              <div>
                {failed().kind === 'not-published'
                  ? t('tender.sourcing.upload-publish-again')
                  : t('tender.sourcing.upload-again')}
              </div>
            </Alert>
          )}
        </Show>
        <Show when={refusal()}>
          {message => (
            <Alert severity="error" testId="tender-upload-error">
              {message()}
            </Alert>
          )}
        </Show>
      </Stack>
    </Dialog>
  );
};
