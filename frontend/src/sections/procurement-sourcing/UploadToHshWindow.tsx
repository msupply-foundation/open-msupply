import { createSignal, For, Show, type Component } from 'solid-js';
import { localisedDateTime, t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { ErrorDetails } from '@/ui/elements/feedback/ErrorDetails';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { Text } from '@/ui/elements/typography/Text';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import {
  blockerText,
  canPressUpload,
  uploadBlockers,
  uploadedNotice,
  uploadResult,
  type UploadBlocker,
  type UploadOutcome,
} from './hsh';
import type { InvitedSupplier } from './invitedSuppliers';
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
 * H3): what will be sent, the notice that suppliers see nothing until it is
 * published, and each thing that stops the upload, with Upload disabled.
 * While uploading it can't be closed. A failure shows the reason with HSH's
 * own words, and Upload stays available to carry on. Success closes it,
 * leaves the success message at the top of the page and re-reads the tender,
 * so the route row shows it uploaded.
 *
 * What stops the upload is worked out from what the Source tab has read; the
 * server checks each again, and anything it finds is shown the same way.
 */
export const UploadToHshWindow: Component<{
  suppliers: readonly InvitedSupplier[];
  hshConnected: boolean;
  lineCount: number | undefined;
  documentCount: number | undefined;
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
            suppliers: props.suppliers,
            now: new Date(),
          })
        : []),
      ...(found?.kind === 'blocked' ? found.blockers : []),
    ]);
  };
  const failure = () => {
    const found = outcome();
    return found?.kind === 'failed' ? found : undefined;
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
      page.setNotice(uploadedNotice(answer.hshUrl));
      page.refetch();
      props.onClose();
    } else if (answer.kind === 'already') {
      page.refetch();
      props.onClose();
    } else setOutcome(answer);
  };

  const deadline = () => page.tender()?.responseDeadlineDatetime;

  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissable={!uploading()}
      width="form"
      title={t('tender.sourcing.upload-to-hsh')}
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
            data-testid="dialog-button-ok"
            disabled={!canPressUpload(blockers(), uploading())}
            loading={uploading()}
            onClick={() => void upload()}
          >
            {t('label.upload')}
          </Button>
        </>
      }
    >
      <Stack gap="md">
        <HStack gap="lg" wrap data-testid="tender-upload-summary">
          <LabelledValue label={t('label.lines')}>
            {props.lineCount ?? ''}
          </LabelledValue>
          <LabelledValue label={t('label.documents-for-suppliers')}>
            {props.documentCount ?? ''}
          </LabelledValue>
          <LabelledValue label={t('label.invited-suppliers')}>
            {props.suppliers.length}
          </LabelledValue>
          <LabelledValue label={t('tender.sourcing.closes')}>
            {deadline() ? localisedDateTime(deadline()!) : ''}
          </LabelledValue>
        </HStack>
        <Alert severity="info" testId="tender-upload-notice">
          {t('tender.sourcing.upload-notice')}
        </Alert>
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
              <div>{t('tender.sourcing.upload-again')}</div>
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
