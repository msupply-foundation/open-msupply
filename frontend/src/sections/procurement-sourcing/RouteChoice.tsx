import { createSignal, Show, untrack, type Component } from 'solid-js';
import { t, tPlural } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { InlineLinkButton } from '@/ui/elements/buttons/InlineLinkButton';
import {
  CancelButton,
  DialogSaveButton,
} from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { RadioGroup } from '@/ui/elements/inputs/RadioGroup';
import { Text } from '@/ui/elements/typography/Text';
import { Stack } from '@/ui/layout/Stack/Stack';
import { byResponse } from '../procurement/frame/responseWords';
import type { TenderFrameFragment } from '../procurement/tender.generated';
import {
  routeWindowNotes,
  type AdvertisingRoute,
  type ChosenRoute,
  type RouteLine,
} from './invitedSuppliers';
import styles from './SourceTab.module.css';

type Wording = Pick<TenderFrameFragment, 'sourcingType' | 'method'>;

/** What each route does, worded by what suppliers send back. */
const hshText = (tender: Wording) =>
  byResponse(tender, {
    bid: t('tender.sourcing.route-hsh-text-bids'),
    quote: t('tender.sourcing.route-hsh-text-quotes'),
  });
const yourselfText = (tender: Wording) =>
  byResponse(tender, {
    bid: t('tender.sourcing.route-yourself-text-bids'),
    quote: t('tender.sourcing.route-yourself-text-quotes'),
  });

/** The same in the Change window, shorter, after the route's name. */
const hshWindowText = (tender: Wording) =>
  byResponse(tender, {
    bid: t('tender.sourcing.route-window-hsh-bids'),
    quote: t('tender.sourcing.route-window-hsh-quotes'),
  });
const yourselfWindowText = (tender: Wording) =>
  byResponse(tender, {
    bid: t('tender.sourcing.route-window-yourself-bids'),
    quote: t('tender.sourcing.route-window-yourself-quotes'),
  });

/**
 * A line with one part of it in bold, as the tenders prototype writes the
 * route: "Sending through **Health Supply Hub**". Plain if the part isn't in
 * the line.
 */
const WithStrong: Component<{ text: string; strong: string }> = props => {
  const at = () => (props.strong ? props.text.indexOf(props.strong) : -1);
  return (
    <Show when={at() >= 0} fallback={props.text}>
      {props.text.slice(0, at())}
      <strong>{props.strong}</strong>
      {props.text.slice(at() + props.strong.length)}
    </Show>
  );
};

/**
 * The Source tab's one question while no route is chosen (spec/procurement/
 * sourcing ui-surface SR1, as the tenders prototype asks it): "How will you
 * send this tender to suppliers?", with a card for each route, each with a
 * filled button of the same weight, so neither reads as the default. Without
 * the create and edit ability the cards have no buttons. Health Supply Hub
 * can't be chosen while the server isn't connected to it, and says why.
 */
export const RouteCards: Component<{
  tender: Wording;
  hshConnected: boolean;
  canChoose: boolean;
  busy: boolean;
  onChoose: (route: ChosenRoute) => void;
}> = props => {
  const card = (
    route: ChosenRoute,
    title: string,
    text: string,
    label: string
  ) => (
    <li
      class={styles.routeCard}
      data-testid={`tender-source-route-card-${route.toLowerCase()}`}
    >
      <Text as="h3" class={styles.routeCardTitle}>
        {title}
      </Text>
      <Text class={styles.routeCardText}>{text}</Text>
      <Show when={props.canChoose}>
        <div class={styles.routeCardAction}>
          <Button
            variant="primary"
            disabled={props.busy || (route === 'HSH' && !props.hshConnected)}
            data-testid={`tender-source-route-choose-${route.toLowerCase()}`}
            onClick={() => props.onChoose(route)}
          >
            {label}
          </Button>
        </div>
        <Show when={route === 'HSH' && !props.hshConnected}>
          <Text variant="bodySmall">
            {t('tender.sourcing.upload-blocked-not-connected')}
          </Text>
        </Show>
      </Show>
    </li>
  );
  return (
    <div class={styles.stage} data-testid="tender-source-route-choice">
      <Text variant="heading" level={2} class={styles.stageHeading}>
        {t('tender.sourcing.route-question')}
      </Text>
      <ul class={styles.routeCards}>
        {card(
          'HSH',
          t('heading.health-supply-hub'),
          hshText(props.tender),
          t('tender.sourcing.use-hsh')
        )}
        {card(
          'OTHER',
          t('tender.sourcing.send-it-yourself'),
          yourselfText(props.tender),
          t('tender.sourcing.send-it-yourself')
        )}
      </ul>
    </div>
  );
};

/**
 * The route, once chosen and until the tender is sent: "Sending through
 * Health Supply Hub" or "Sending it yourself", then Change, or, on HSH for a
 * user who isn't a procurement approver, "Only a procurement approver can
 * change this".
 */
export const RouteLineText: Component<{
  line: RouteLine;
  onChange: () => void;
}> = props => (
  <span class={styles.routeLine} data-testid="tender-source-route-line">
    <span>
      {props.line.route === 'HSH' ? (
        <WithStrong
          text={t('tender.sourcing.route-line-hsh')}
          strong={t('heading.health-supply-hub')}
        />
      ) : (
        <WithStrong
          text={t('tender.sourcing.route-line-yourself', {
            yourself: t('tender.sourcing.route-line-yourself-word'),
          })}
          strong={t('tender.sourcing.route-line-yourself-word')}
        />
      )}
    </span>
    <Show when={props.line.change !== 'none'}>
      <span aria-hidden="true">·</span>
      <Show
        when={props.line.change === 'change'}
        fallback={
          <span data-testid="tender-source-route-approver-only">
            {t('tender.sourcing.route-approver-only')}
          </span>
        }
      >
        <InlineLinkButton
          tone="action"
          testId="tender-source-route-change"
          onClick={() => props.onChange()}
        >
          {t('label.change')}
        </InlineLinkButton>
      </Show>
    </Show>
  </span>
);

/**
 * Change: "How will you send this tender?", both routes as cards, then Cancel
 * and Save. Moving a tender onto Health Supply Hub tells an officer only an
 * approver can take it off again, and says the suppliers invited here are
 * removed, as on HSH suppliers are invited there.
 */
export const RouteWindow: Component<{
  tender: Wording;
  current: AdvertisingRoute | undefined;
  hshConnected: boolean;
  isApprover: boolean;
  invitedCount: number;
  saving: boolean;
  error?: string;
  onSave: (route: ChosenRoute) => void;
  onClose: () => void;
}> = props => {
  // Starts on the current route, as the window opens; a re-read while it is
  // open doesn't change what the user is choosing.
  const [chosen, setChosen] = createSignal<ChosenRoute>(
    untrack(() => props.current) ?? 'HSH'
  );
  const notes = () =>
    routeWindowNotes({
      current: props.current,
      chosen: chosen(),
      isApprover: props.isApprover,
      invitedCount: props.invitedCount,
    });
  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissable={!props.saving}
      width="form"
      title={t('tender.sourcing.route-window-title')}
      testId="tender-route-window"
      actions={
        <>
          <CancelButton
            data-testid="dialog-button-cancel"
            disabled={props.saving}
            onClick={props.onClose}
          />
          <DialogSaveButton
            data-testid="dialog-button-ok"
            disabled={chosen() === props.current}
            loading={props.saving}
            onClick={() => props.onSave(chosen())}
          />
        </>
      }
    >
      <Stack gap="md">
        <RadioGroup
          label={t('tender.sourcing.route-window-title')}
          hideLabel
          appearance="card"
          value={chosen()}
          onChange={value => setChosen(value as ChosenRoute)}
          options={[
            {
              value: 'HSH',
              label: t('heading.health-supply-hub'),
              description: hshWindowText(props.tender),
              disabled: !props.hshConnected && props.current !== 'HSH',
              testId: 'tender-route-option-hsh',
            },
            {
              value: 'OTHER',
              label: t('tender.sourcing.send-it-yourself'),
              description: yourselfWindowText(props.tender),
              testId: 'tender-route-option-other',
            },
          ]}
        />
        <Show when={notes().approverOnly}>
          <Alert severity="neutral" compact testId="tender-route-approver-note">
            {t('tender.sourcing.route-approver-note')}
          </Alert>
        </Show>
        <Show when={notes().removed > 0}>
          <Alert severity="warning" compact testId="tender-route-removed-note">
            {tPlural('tender.sourcing.route-removed-note', notes().removed)}
          </Alert>
        </Show>
        <Show when={props.error}>
          <Alert severity="error">{props.error}</Alert>
        </Show>
      </Stack>
    </Dialog>
  );
};
