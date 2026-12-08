import { createSignal, For, Show, untrack, type JSX } from 'solid-js';
import { localisedDateTime, t, type LocaleKey } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import {
  CancelButton,
  DialogSaveButton,
} from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { RadioGroup } from '@/ui/elements/inputs/RadioGroup';
import { Text } from '@/ui/elements/typography/Text';
import { CardGrid } from '@/ui/layout/CardGrid/CardGrid';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import type { InvitedSupplier } from './invitedSuppliers';
import {
  closesParts,
  removedWarning,
  routeLineKey,
  suppliersRemovedByMove,
  warnsApproverOnly,
  type DatesCard,
  type Route,
  type RouteChange,
} from './routeChoice';
import { EMPHASIS_MARKS, emphasisParts } from './emphasis';
import styles from './SourceTab.module.css';

// The Source tab's route surfaces (spec/procurement/sourcing ui-surface SR1):
// the question while no route is chosen, the route line with Change, the
// Change window, the dates card, and the arrow to Add suppliers. Each route's
// page with no supplier listed is the supplier table's empty state
// (SourceTab).

/**
 * A whole sentence with one emphasised stretch, marked in the string by
 * `{{start}}` and `{{end}}` so a language places the emphasis where its own
 * word order puts it. A sentence with no marks is shown as it is.
 * `strongTestId` names the emphasised stretch for the e2e suites.
 */
export const withEmphasis = (
  key: LocaleKey,
  values: Record<string, string> = {},
  strongTestId?: string
): JSX.Element => {
  const text = t(key, { ...values, ...EMPHASIS_MARKS });
  const parts = emphasisParts(text);
  if (!parts) return text;
  return (
    <>
      {parts.before}
      <strong data-testid={strongTestId}>{parts.strong}</strong>
      {parts.after}
    </>
  );
};

/**
 * The one question while a route isn't chosen, with a card per route. Both
 * buttons look the same, so neither reads as the default; the one pressed
 * shows it is working while the route saves.
 */
export const RouteQuestion = (props: {
  busy: boolean;
  canChoose: boolean;
  onChoose: (route: Route) => void;
}) => {
  const [pressed, setPressed] = createSignal<Route>();
  const card = (route: Route, title: LocaleKey, text: LocaleKey) => {
    const id = route.toLowerCase();
    return (
      <div
        role="listitem"
        class={styles.routeCard}
        data-testid={`tender-source-route-${id}`}
      >
        <Text variant="heading" level={3}>
          {t(title)}
        </Text>
        <Text>{t(text)}</Text>
        <div class={styles.routeCardAction}>
          <Button
            variant="primary"
            disabled={!props.canChoose || props.busy}
            loading={props.busy && pressed() === route}
            data-testid={`tender-source-choose-${id}`}
            onClick={() => {
              setPressed(route);
              props.onChoose(route);
            }}
          >
            {t(
              route === 'HSH'
                ? 'tender.sourcing.route-hsh-button'
                : 'tender.sourcing.route-yourself-button'
            )}
          </Button>
        </div>
      </div>
    );
  };
  return (
    <section class={styles.question} data-testid="tender-source-route-question">
      <Stack gap="md" class={styles.questionBody}>
        {/* The tab leads with the question, as the stage page after it leads
            with its heading. */}
        <Text variant="leadHeading" level={2}>
          {t('tender.sourcing.route-question')}
        </Text>
        {/* Equal height, so the two buttons line up at the cards' foot. */}
        <CardGrid minColumnWidth="16rem" equalHeight role="list">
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
        </CardGrid>
      </Stack>
    </section>
  );
};

/**
 * "Sending through **Health Supply Hub** · Change", at the start of the
 * toolbar until the tender is sent, with Change only in Planning. Off HSH only
 * for a procurement approver: anyone else reads why there is no Change.
 */
export const RouteLine = (props: {
  route: Route;
  change: RouteChange;
  onChange: () => void;
}) => (
  <HStack wrap gap="sm" align="center" data-testid="tender-source-route-line">
    <Text as="span">{withEmphasis(routeLineKey(props.route))}</Text>
    <Show when={props.change === 'change'}>
      <Text as="span" aria-hidden="true">
        ·
      </Text>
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
      <Text as="span">{`· ${t('tender.sourcing.route-approver-only')}`}</Text>
    </Show>
  </HStack>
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
    if (saving() || chosen() === props.current) return;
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
          <DialogSaveButton
            loading={saving()}
            disabled={chosen() === props.current}
            onClick={() => void save()}
            data-testid="dialog-button-save"
          />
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
 * The dates card, from confirming on: Advertised from and Quotes close with a
 * countdown, or Quotes closed alone after the deadline. A white card on the
 * grey stage page, each label in grey at the start and its date in bold at
 * the end, the countdown after it in regular weight, as the tenders
 * prototype has it.
 *
 * A grid of its own rather than `LabelledValue layout="spread"`: the grid
 * gives every row one label column, so the dates line up across rows, and
 * the bold value, which `spread` doesn't.
 */
export const DatesCardView = (props: {
  card: DatesCard;
  /** Under the dates: where they are changed, once HSH owns them. */
  note?: string;
}) => {
  const rows = (): {
    label: string;
    value: string;
    countdown?: { before: string; after: string };
  }[] => {
    const card = props.card;
    if (card.kind === 'closed')
      return [
        {
          label: t('tender.sourcing.dates-quotes-closed'),
          value: card.closed ? localisedDateTime(card.closed) : '',
        },
      ];
    const closes = card.closes
      ? closesParts(localisedDateTime(card.closes), card.days ?? 0)
      : undefined;
    return [
      {
        label: t('tender.sourcing.dates-advertised-from'),
        value: card.advertisedFrom
          ? localisedDateTime(card.advertisedFrom)
          : t('tender.sourcing.dates-when-published'),
      },
      {
        label: t('tender.sourcing.dates-quotes-close'),
        value: closes?.datetime ?? '',
        countdown: closes && { before: closes.before, after: closes.after },
      },
    ];
  };
  // The note sits under the card: a list of dates holds only its labels and
  // values.
  return (
    <>
      <dl class={styles.datesCard} data-testid="tender-source-dates">
        <For each={rows()}>
          {row => (
            <>
              <dt class={styles.datesLabel}>{row.label}</dt>
              <dd class={styles.datesValue}>
                <Show when={row.countdown?.before}>
                  {before => <span class={styles.countdown}>{before()}</span>}
                </Show>
                {row.value}
                <Show when={row.countdown?.after}>
                  {after => <span class={styles.countdown}>{after()}</span>}
                </Show>
              </dd>
            </>
          )}
        </For>
      </dl>
      <Show when={props.note}>
        {note => (
          <Text variant="bodySmall" data-testid="tender-source-dates-on-hsh">
            {note()}
          </Text>
        )}
      </Show>
    </>
  );
};

/**
 * The dotted arrow from the empty list up to Add suppliers, hung off the
 * button itself so it points at it whatever the button's label is in the
 * user's language and wherever the toolbar wraps it. Drawn, so hidden from
 * screen readers: the line under the heading names the button.
 */
export const AddSuppliersArrow = () => (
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
);
