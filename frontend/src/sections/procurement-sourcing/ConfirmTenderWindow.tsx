import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  Match,
  on,
  Show,
  Switch,
  type Component,
  type JSX,
} from 'solid-js';
import { useLocation } from '@solidjs/router';
import { t, tPlural } from '@/intl';
import {
  customFieldDefinitions,
  customFieldValue,
  resolveOptionName,
  shownCustomFields,
} from '@/domain/customFields';
import { hasPermission } from '@/store/storeContext';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { RecordLink } from '@/ui/elements/typography/RecordLink';
import { ChevronRightIcon, LockIcon } from '@/ui/icons';
import { Stack } from '@/ui/layout/Stack/Stack';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import { TenderLines } from '../procurement-items/tenderItems.generated';
import { STEP_LABEL_KEY } from '../procurement/frame/tenderSteps';
import {
  canPressConfirm,
  cannotConfirmMessage,
  confirmGapLines,
  confirmReview,
  gapCount,
  gapLinkSearch,
  gapText,
  listsSourceGap,
  openingStepFlags,
  sourceReviewLink,
  sourceReviewTitle,
  type GapStep,
} from './confirmWindow';
import { confirmTender, confirmedNotice } from './statusMoves';
import { TenderConfirmWindow } from './tenderStatusMoves.generated';
import styles from './ConfirmTenderWindow.module.css';

/** The tender scope's category custom field, as the Plan tab reads it. */
const CATEGORY_KEY = 'tender_category';

/**
 * The Review and confirm window (spec/procurement/sourcing ui-surface SR7), as
 * the tenders prototype lays it out: why the user can't confirm, every gap as
 * a link to its tab (the first focused), then what is being confirmed, one
 * block per step (Plan, Items, Source), each with its "to fix" count and a
 * link back to its page; then the lock note. Opening it
 * lists every page's gaps on its step. Confirming closes it and leaves the
 * success message at the top of the page; a rejection shows here, and the
 * window stays open and re-reads what is missing.
 *
 * It is opened from the Source tab, which owns the Source step's flag: the
 * window calls `onSourceGapListed` when it lists the Source gap, and
 * `onRejected` after a rejection, so the tab re-reads its suppliers and agrees
 * with the window's re-read.
 */
export const ConfirmTenderWindow: Component<{
  onClose: () => void;
  onSourceGapListed: () => void;
  onRejected: () => void;
}> = props => {
  const page = useTenderPage();
  const location = useLocation();

  // Read without suspending: the window opens over the open tab.
  const [data, { refetch }] = createResource(
    () => ({ storeId: page.storeId, tenderId: page.tenderId }),
    async variables => {
      const [window, lines] = await Promise.all([
        graphqlFetch(TenderConfirmWindow, variables),
        graphqlFetch(TenderLines, variables),
      ]);
      if (window.kind !== 'success' || lines.kind !== 'success')
        return undefined;
      const { tender, tenderConfirmPermission, tenderSuppliers } = window.data;
      if (tender.__typename !== 'TenderNode') return undefined;
      return {
        tender,
        permission:
          tenderConfirmPermission.__typename === 'TenderConfirmPermissionNode'
            ? tenderConfirmPermission
            : undefined,
        suppliers:
          tenderSuppliers.__typename === 'TenderSupplierConnector'
            ? tenderSuppliers.nodes
            : [],
        lines:
          lines.data.tenderLines.__typename === 'TenderLineConnector'
            ? lines.data.tenderLines.nodes
            : [],
      };
    }
  );
  const loaded = () => gated(data);
  const gaps = () => loaded()?.tender.confirmGaps ?? [];
  const lines = () => loaded()?.lines ?? [];
  const gapList = () => confirmGapLines(gaps(), lines());
  const cannot = () => cannotConfirmMessage(loaded()?.permission);
  // The category's name where the deployment shows the field, as Plan does.
  const categoryDefinitions = customFieldDefinitions('tender');
  const category = (): string | undefined => {
    const definition = shownCustomFields(categoryDefinitions.noSuspense()).find(
      field => field.key === CATEGORY_KEY
    );
    if (!definition) return undefined;
    const value = customFieldValue(loaded()?.tender.customFields, CATEGORY_KEY);
    return typeof value === 'string' && value
      ? resolveOptionName(definition, value)
      : '';
  };
  const review = createMemo(() => {
    const read = loaded();
    return read
      ? confirmReview(read.tender, read.lines, read.suppliers, category())
      : undefined;
  });
  const toFix = (step: GapStep) => gapCount(gapList(), step);

  // The first gap has focus once the window has read them, so Enter goes to
  // it, as the prototype does.
  let firstGap: HTMLAnchorElement | undefined;
  createEffect(
    on(
      () => gapList().length > 0,
      some => {
        if (some) queueMicrotask(() => firstGap?.focus());
      }
    )
  );

  // Opening the window lists every page's gaps on its step.
  createEffect(() => {
    if (!loaded()) return;
    const flags = openingStepFlags(gaps(), lines());
    page.setStepFlag('plan', flags.plan);
    page.setStepFlag('items', flags.items);
    if (listsSourceGap(gaps())) props.onSourceGapListed();
  });

  const [working, setWorking] = createSignal(false);
  const [rejection, setRejection] = createSignal<string>();

  const confirm = async () => {
    if (!canPressConfirm(gaps(), loaded()?.permission, working())) return;
    setWorking(true);
    setRejection(undefined);
    const outcome = await confirmTender(page.storeId, page.tenderId);
    setWorking(false);
    if (outcome.kind === 'moved') {
      page.setNotice(confirmedNotice(page.tender()?.advertisingRoute));
      page.refetch();
      props.onClose();
    } else if (outcome.kind === 'rejected') {
      setRejection(outcome.message);
      void refetch();
      props.onRejected();
    }
  };

  const gapHref = (step: GapStep) =>
    `${location.pathname}?${new URLSearchParams(gapLinkSearch(step))}`;
  const stepHref = (step: GapStep) =>
    `${location.pathname}?${new URLSearchParams({ tab: step })}`;

  // One block per step: its number, title, " · n to fix", and the link back
  // to its page, which closes the window.
  const step = (
    n: number,
    key: GapStep,
    reviewLabel: string | undefined,
    body: () => JSX.Element
  ) => (
    <section
      class={styles.step}
      aria-label={t(STEP_LABEL_KEY[key])}
      data-testid={`tender-confirm-step-${key}`}
    >
      <div class={styles.stepHead}>
        <span class={styles.stepNumber} aria-hidden="true">
          {n}
        </span>
        <h3 class={styles.stepTitle}>{t(STEP_LABEL_KEY[key])}</h3>
        <Show when={toFix(key) > 0}>
          <span class={styles.toFix}>
            · {t('tender.plan.step-to-fix', { count: toFix(key) })}
          </span>
        </Show>
        <Show when={reviewLabel}>
          {label => (
            <RecordLink
              href={stepHref(key)}
              class={styles.review}
              testId={`tender-confirm-review-${key}`}
              onClick={() => props.onClose()}
            >
              {label()}
              <ChevronRightIcon aria-hidden="true" />
            </RecordLink>
          )}
        </Show>
      </div>
      <div class={styles.stepBody}>{body()}</div>
    </section>
  );

  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissable={!working()}
      width="form"
      closeButton
      title={t('tender.sourcing.review-and-confirm-title')}
      testId="tender-confirm-window"
      actions={
        <>
          <CancelButton
            data-testid="dialog-button-cancel"
            disabled={working()}
            onClick={props.onClose}
          />
          <Button
            variant="primary"
            confirms="plain"
            data-testid="dialog-button-ok"
            disabled={!canPressConfirm(gaps(), loaded()?.permission, working())}
            loading={working()}
            onClick={() => void confirm()}
          >
            {t('tender.sourcing.confirm-tender')}
          </Button>
        </>
      }
    >
      <Stack gap="md">
        {/* Information, not a problem: blue, so the window's one amber box
            is what still needs fixing. */}
        <Show when={cannot()}>
          {message => (
            <Alert severity="info" testId="tender-confirm-cannot">
              {message()}
            </Alert>
          )}
        </Show>
        {/* Amber, as the pages' notices are: these block confirming, they
            aren't errors. Each names its step and links to it. */}
        <Show when={gapList().length > 0}>
          <Alert severity="warning" testId="tender-confirm-gaps">
            <span>
              {tPlural('tender.sourcing.gaps-heading', gapList().length)}
            </span>
            <ul class={styles.gaps}>
              <For each={gapList()}>
                {(line, index) => (
                  <li>
                    <RecordLink
                      ref={(el: HTMLAnchorElement) => {
                        if (index() === 0) firstGap = el;
                      }}
                      href={gapHref(line.step)}
                      testId={`tender-confirm-gap-${line.step}`}
                      onClick={() => props.onClose()}
                    >
                      {gapText(line)}
                    </RecordLink>
                  </li>
                )}
              </For>
            </ul>
          </Alert>
        </Show>
        {/* What is being confirmed, to read before confirming, whether or not
            anything is missing. */}
        <Show when={review()}>
          {read => (
            <div class={styles.steps} data-testid="tender-confirm-summary">
              {step(1, 'plan', t('tender.sourcing.review-plan'), () => (
                <>
                  <div class={styles.head}>
                    <strong class={styles.description}>
                      {read().plan.description}
                    </strong>
                    <span class={styles.secondary}>{read().plan.sourcing}</span>
                  </div>
                  <dl class={styles.facts}>
                    <For each={read().plan.facts}>
                      {fact => (
                        <div class={styles.fact} data-testid={fact.testId}>
                          <dt>{fact.label}</dt>
                          <dd>{fact.value}</dd>
                        </div>
                      )}
                    </For>
                  </dl>
                  <div class={styles.group}>
                    <h4 class={styles.groupTitle}>
                      {t('tender.plan.suppliers-title')}
                    </h4>
                    <Show
                      when={read().plan.documents.length > 0}
                      fallback={<p class={styles.muted}>{t('label.none')}</p>}
                    >
                      <ul class={styles.list}>
                        <For each={read().plan.documents}>
                          {name => <li>{name}</li>}
                        </For>
                      </ul>
                    </Show>
                  </div>
                </>
              ))}
              {step(2, 'items', t('tender.sourcing.review-items'), () => (
                <div class={styles.group}>
                  <h4 class={styles.groupTitle}>
                    {tPlural(
                      'tender.sourcing.summary-items',
                      read().items.total
                    )}
                  </h4>
                  <Show when={read().items.total > 0}>
                    <dl class={styles.counts}>
                      <For each={read().items.counts}>
                        {count => (
                          <div class={styles.count} data-testid={count.testId}>
                            <dt>{count.label}</dt>
                            <dd>{count.value}</dd>
                          </div>
                        )}
                      </For>
                    </dl>
                  </Show>
                </div>
              ))}
              {step(
                3,
                'source',
                (() => {
                  const key = sourceReviewLink(
                    read().source,
                    hasPermission('TENDER_CONFIRM')
                  );
                  return key ? t(key) : undefined;
                })(),
                () => (
                  <div class={styles.group}>
                    <h4 class={styles.groupTitle}>
                      {sourceReviewTitle(read().source)}
                    </h4>
                    <Switch>
                      <Match when={!read().source.route}>
                        <p class={styles.muted}>
                          {t('tender.sourcing.review-route-not-chosen')}
                        </p>
                      </Match>
                      <Match when={read().source.route === 'HSH'}>
                        <p
                          class={styles.muted}
                          data-testid="tender-confirm-hsh-suppliers"
                        >
                          {t('tender.sourcing.confirm-hsh-suppliers')}
                        </p>
                      </Match>
                      <Match when={read().source.suppliers.length > 0}>
                        <ul class={styles.list}>
                          <For each={read().source.suppliers}>
                            {supplier => (
                              <li class={styles.supplier}>
                                <span class={styles.code}>{supplier.code}</span>
                                <span>{supplier.name}</span>
                              </li>
                            )}
                          </For>
                        </ul>
                      </Match>
                    </Switch>
                  </div>
                )
              )}
            </div>
          )}
        </Show>
        <Show when={rejection()}>
          {message => (
            <Alert severity="error" testId="tender-confirm-error">
              {message()}
            </Alert>
          )}
        </Show>
        <Alert
          severity="neutral"
          icon={LockIcon}
          compact
          testId="tender-confirm-lock-note"
        >
          {t('tender.sourcing.lock-note')}
        </Alert>
      </Stack>
    </Dialog>
  );
};
