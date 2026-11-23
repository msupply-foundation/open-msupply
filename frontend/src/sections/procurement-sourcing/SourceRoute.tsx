import { createSignal, For, Show, untrack, type JSX } from 'solid-js';
import { localisedDateTime, t, type LocaleKey } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { RadioGroup } from '@/ui/elements/inputs/RadioGroup';
import { Text } from '@/ui/elements/typography/Text';
import { Stack } from '@/ui/layout/Stack/Stack';
import type { InvitedSupplier } from './invitedSuppliers';
import {
  countdown,
  HSH_STAGE_TEXT,
  removedWarning,
  routeLineKey,
  suppliersRemovedByMove,
  warnsApproverOnly,
  type DatesCard,
  type HshStage,
  type Route,
  type RouteChange,
} from './routeChoice';
import styles from './SourceTab.module.css';

// The Source tab's route surfaces (spec/procurement/sourcing ui-surface SR1):
// the question while no route is chosen, the route line with Change, the
// Change window, each route's page while no supplier is listed, and the
// dates card.

/** A message with one emphasised value, `{{route}}`, kept in its place. */
const withStrong = (key: LocaleKey, strong: string): JSX.Element => {
  const marker = '\u0000';
  const [before, after] = t(key, { route: marker }).split(marker);
  return (
    <>
      {before}
      <strong>{strong}</strong>
      {after}
    </>
  );
};

const ROUTE_NAME: Record<Route, LocaleKey> = {
  HSH: 'tender.sourcing.route-hsh-name',
  OTHER: 'tender.sourcing.route-yourself-name',
};

/**
 * The one question while a route isn't chosen, with a card per route. Both
 * buttons look the same, so neither reads as the default.
 */
export const RouteQuestion = (props: {
  busy: boolean;
  canChoose: boolean;
  onChoose: (route: Route) => void;
}) => {
  const card = (route: Route, title: LocaleKey, text: LocaleKey) => (
    <li class={styles.routeCard} data-testid={`tender-source-route-${route}`}>
      <Text variant="heading" level={3}>
        {t(title)}
      </Text>
      <Text>{t(text)}</Text>
      <div class={styles.routeCardAction}>
        <Button
          variant="primary"
          disabled={!props.canChoose || props.busy}
          data-testid={`tender-source-choose-${route}`}
          onClick={() => props.onChoose(route)}
        >
          {t(
            route === 'HSH'
              ? 'tender.sourcing.route-hsh-button'
              : 'tender.sourcing.route-yourself-button'
          )}
        </Button>
      </div>
    </li>
  );
  return (
    <section class={styles.page} data-testid="tender-source-route-question">
      <div class={styles.pageBody}>
        <Text variant="heading" level={2}>
          {t('tender.sourcing.route-question')}
        </Text>
        <ul class={styles.routeCards}>
          {card(
            'HSH',
            'tender.sourcing.route-hsh-title',
            'tender.sourcing.route-hsh-text'
          )}
          {card(
            'OTHER',
            'tender.sourcing.route-yourself-title',
            'tender.sourcing.route-yourself-text'
          )}
        </ul>
      </div>
    </section>
  );
};

/**
 * "Sending through **Health Supply Hub** · Change", at the start of the
 * toolbar until the tender is sent. Off HSH only for a procurement approver:
 * anyone else reads why there is no Change.
 */
export const RouteLine = (props: {
  route: Route;
  change: RouteChange;
  onChange: () => void;
}) => (
  <Text
    as="span"
    class={styles.routeLine}
    data-testid="tender-source-route-line"
  >
    {withStrong(routeLineKey(props.route), t(ROUTE_NAME[props.route]))}
    <Show when={props.change === 'change'}>
      {' · '}
      <Button
        variant="ghost"
        size="small"
        onClick={() => props.onChange()}
        data-testid="tender-source-route-change"
      >
        {t('tender.sourcing.route-change')}
      </Button>
    </Show>
    <Show when={props.change === 'approver-only'}>
      {` · ${t('tender.sourcing.route-approver-only')}`}
    </Show>
  </Text>
);

/**
 * Change: both routes, Cancel and Save. Moving onto HSH says how many of the
 * suppliers added here are removed, and a user who can't confirm tenders is
 * told first that only an approver can move it back.
 */
export const ChangeRouteWindow = (props: {
  current: Route;
  suppliers: readonly InvitedSupplier[];
  canConfirm: boolean;
  onClose: () => void;
  /** Resolves to the server's reason when it refuses the change. */
  onSave: (route: Route) => Promise<string | undefined>;
}) => {
  // The window opens on the current route; a re-read while it is open
  // doesn't move the user's choice.
  const [chosen, setChosen] = createSignal<Route>(untrack(() => props.current));
  const [saving, setSaving] = createSignal(false);
  // Why Save was refused, shown here: the tab's alert is behind the window.
  const [refused, setRefused] = createSignal<string>();
  const removed = () =>
    suppliersRemovedByMove(props.current, chosen(), props.suppliers);
  const save = async () => {
    setRefused(undefined);
    setSaving(true);
    setRefused(await props.onSave(chosen()));
    setSaving(false);
  };
  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissable={!saving()}
      width="form"
      title={t('tender.sourcing.route-change-title')}
      testId="tender-source-route-window"
      actions={
        <>
          <CancelButton
            onClick={props.onClose}
            disabled={saving()}
            data-testid="dialog-button-cancel"
          />
          <Button
            variant="primary"
            loading={saving()}
            disabled={chosen() === props.current}
            onClick={() => void save()}
            data-testid="dialog-button-save"
          >
            {t('button.save')}
          </Button>
        </>
      }
    >
      <Stack gap="md" data-testid="tender-source-route-options">
        <RadioGroup
          label={t('tender.sourcing.route-change-title')}
          hideLabel
          appearance="card"
          value={chosen()}
          onChange={value => setChosen(value as Route)}
          options={[
            {
              value: 'HSH',
              label: t('tender.sourcing.route-hsh-title'),
              description: t('tender.sourcing.route-hsh-short'),
            },
            {
              value: 'OTHER',
              label: t('tender.sourcing.route-yourself-title'),
              description: t('tender.sourcing.route-yourself-short'),
            },
          ]}
        />
        <Show
          when={warnsApproverOnly(props.current, chosen(), props.canConfirm)}
        >
          <Alert severity="neutral" testId="tender-source-route-approver-note">
            {t('tender.sourcing.route-approver-note')}
          </Alert>
        </Show>
        <Show when={removed() > 0}>
          <Alert severity="warning" testId="tender-source-route-removes">
            {removedWarning(removed())}
          </Alert>
        </Show>
        <Show when={refused()}>
          {reason => (
            <Alert severity="error" testId="tender-source-route-refused">
              {reason()}
            </Alert>
          )}
        </Show>
      </Stack>
    </Dialog>
  );
};

/**
 * The dates card, from confirming on: label beside value, Advertised from and
 * Quotes close with a countdown, or Quotes closed alone after the deadline.
 */
export const DatesCardView = (props: { card: DatesCard }) => {
  const rows = (): { label: string; value: string }[] => {
    const card = props.card;
    if (card.kind === 'closed')
      return [
        {
          label: t('tender.sourcing.dates-quotes-closed'),
          value: card.closed ? localisedDateTime(card.closed) : '',
        },
      ];
    return [
      {
        label: t('tender.sourcing.dates-advertised-from'),
        value: card.advertisedFrom
          ? localisedDateTime(card.advertisedFrom)
          : t('tender.sourcing.dates-when-uploaded'),
      },
      {
        label: t('tender.sourcing.dates-quotes-close'),
        value: card.closes
          ? `${localisedDateTime(card.closes)} (${countdown(card.days ?? 0)})`
          : '',
      },
    ];
  };
  return (
    <dl class={styles.datesCard} data-testid="tender-source-dates">
      <For each={rows()}>
        {row => (
          <>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </>
        )}
      </For>
    </dl>
  );
};

/**
 * Health Supply Hub with no supplier listed: the stage's heading and line,
 * centred, the dates card from confirming on, and the step forward under
 * them while there is one.
 */
export const HshStagePage = (props: {
  stage: HshStage;
  card?: DatesCard;
  action?: JSX.Element;
}) => (
  <section class={styles.page} data-testid="tender-source-hsh-page">
    <div class={styles.pageBody}>
      <Text variant="heading" level={2}>
        {t(HSH_STAGE_TEXT[props.stage].heading)}
      </Text>
      <Text class={styles.lead}>{t(HSH_STAGE_TEXT[props.stage].line)}</Text>
      <Show when={props.card}>{card => <DatesCardView card={card()} />}</Show>
      <Show when={props.action}>
        <div class={styles.pageActions}>{props.action}</div>
      </Show>
    </div>
  </section>
);

/**
 * Sending it yourself with no supplier yet: what to do, naming the toolbar's
 * Add suppliers, with a dotted arrow up to it. The arrow is drawn, so it is
 * hidden from screen readers: the line says where the button is.
 */
export const YourselfEmptyPage = (props: { direct: boolean }) => (
  <section class={styles.page} data-testid="tender-source-yourself-page">
    <svg
      class={styles.arrow}
      viewBox="0 0 48 64"
      aria-hidden="true"
      data-testid="tender-source-add-arrow"
    >
      <path
        d="M14 60 C 10 40, 19 21, 31 7"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-dasharray="1 7"
      />
      <path
        d="M21.5 10 L31 7 L29.5 16.9"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
    <div class={styles.pageBody}>
      <Text variant="heading" level={2}>
        {t(
          props.direct
            ? 'tender.sourcing.yourself-heading-direct'
            : 'tender.sourcing.yourself-heading'
        )}
      </Text>
      <Text class={styles.lead}>
        {t(
          props.direct
            ? 'tender.sourcing.yourself-line-direct'
            : 'tender.sourcing.yourself-line'
        )}
      </Text>
    </div>
  </section>
);
