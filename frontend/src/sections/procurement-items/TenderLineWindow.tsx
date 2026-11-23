import { createMemo, mergeProps, Show, type Component } from 'solid-js';
import { formatNumber, t } from '@/intl';
import { storePath } from '@/nav/storeRelativePath';
import { LinkButton } from '@/ui/elements/buttons/LinkButton';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { CatalogueIcon, EyeIcon, LockIcon } from '@/ui/icons';
import { InsetPanel } from '@/ui/layout/InsetPanel/InsetPanel';
import { Stack } from '@/ui/layout/Stack/Stack';
import { createFocusTarget } from '@/ui/utils/createFocusTarget';
import { LineHistoryCards } from './LineHistoryCards';
import { LineQuantityCard } from './LineQuantityCard';
import {
  createLineWindow,
  openingField,
  showsItemSearch,
  showsLineLockedNotice,
  windowGrown,
  type LineWindowOptions,
  type OpeningField,
} from './lineWindow';
import { EMPTY, LineItem } from './LineItem';
import { TenderLineFooter, TenderLineFooterLead } from './TenderLineFooter';
import styles from './TenderLineWindow.module.css';

/**
 * The line window (spec/procurement/items ui-surface I2): adds items, or
 * shows one line's quantity and notes and changes those the tender's status
 * leaves open. Mounted only while open; Save & previous and Save & next move
 * it to another line in place, and Save & next on a new line clears it for
 * the next item.
 *
 * A new line opens small, the item search alone, and grows to the working
 * size once an item is picked, never shrinking back while open, as the
 * purchase order line window does: Save & next keeps the size, with the
 * search over the space.
 */
export const TenderLineWindow: Component<
  Omit<LineWindowOptions, 'onStepped'> & { storeId: string }
> = props => {
  const focus: Record<OpeningField, ReturnType<typeof createFocusTarget>> = {
    item: createFocusTarget(),
    total: createFocusTarget(),
    internalComment: createFocusTarget(),
  };
  const options = mergeProps(props, { onStepped: () => opening()?.focus() });
  const state = createLineWindow(options);
  const opening = () => {
    const field = openingField(state.isNew(), state.fields());
    return field && focus[field];
  };

  const workingSize = createMemo<boolean>(
    grown => windowGrown(grown, state.isNew(), state.item() !== undefined),
    false
  );

  // The item the window is on: the line's, or the one picked for a new line.
  const shownItem = () => {
    const open = state.line();
    if (open)
      return { id: open.itemId, code: open.itemCode, name: open.itemName };
    return state.item();
  };
  const noteText = (text: string) => text.trim() || EMPTY;

  const itemDetails = (itemId: string) => (
    <LinkButton
      href={storePath(props.storeId, `catalogue/items/${itemId}`)}
      target="_blank"
      rel="noopener"
      variant="ghost"
      size="small"
      icon={<CatalogueIcon />}
      title={t('tender.items.item-details-hint')}
      data-testid="tender-line-item-details"
    >
      {t('tender.items.item-details')}
    </LinkButton>
  );

  const position = () => {
    const { line, of } = state.position();
    return of === undefined
      ? t('tender.items.line', { line: formatNumber(line) })
      : t('tender.items.line-of', {
          line: formatNumber(line),
          count: formatNumber(of),
        });
  };

  return (
    <Dialog
      open
      onClose={state.cancel}
      dismissable={!state.busy()}
      size={workingSize() ? 'full' : 'auto'}
      widthRem={44}
      minBodyHeightRem={workingSize() ? 30 : undefined}
      testId="tender-line-window"
      ariaLabel={state.line()?.itemName ?? t('heading.add-item')}
      title={
        <div class={styles.titleBlock}>
          {/* The code first, on its own small line above the name, as the
              item lists and the search put the code before the name. */}
          <Show when={state.line()}>
            {open => (
              <span class={styles.titleCode} data-testid="tender-line-code">
                <span class={styles.mono}>{open().itemCode}</span>
                <Show when={open().unitName}>{unit => <> · {unit()}</>}</Show>
              </span>
            )}
          </Show>
          <div class={styles.titleRow}>
            <h2 class={styles.titleName}>
              {state.line()?.itemName ?? t('heading.add-item')}
            </h2>
            <Show when={state.line()}>
              {open => (
                <span class={styles.titleAction}>
                  {itemDetails(open().itemId)}
                </span>
              )}
            </Show>
            <span
              class={styles.titlePosition}
              data-testid="tender-line-position"
            >
              {position()}
            </span>
          </div>
        </div>
      }
      initialFocus={opening()}
      actionsLead={
        <TenderLineFooterLead
          hasPrevious={state.hasNeighbour('previous')}
          running={state.running()}
          canStep={state.canStep}
          step={direction => void state.step(direction)}
        />
      }
      actions={
        <TenderLineFooter
          isNew={state.isNew()}
          running={state.running()}
          canAdd={state.canAdd()}
          canStep={state.canStep}
          step={direction => void state.step(direction)}
          ok={() => void state.ok()}
          cancel={state.cancel}
        />
      }
    >
      <Stack gap="md">
        <Show when={showsItemSearch(state.isNew())}>
          <div class={styles.searchRow}>
            <LineItem
              storeId={props.storeId}
              focusTarget={focus.item}
              state={state}
              // The cursor goes on to Total, the number to enter, once the
              // quantity card has rendered (OMS-REG-PRCM-ITM-02.13).
              onPicked={() => requestAnimationFrame(() => focus.total.focus())}
            />
            <Show when={state.item()}>
              {picked => (
                <span class={styles.searchAction}>
                  {itemDetails(picked().id)}
                </span>
              )}
            </Show>
          </div>
        </Show>

        {/* What the item is, read from the catalogue: plain text under the
            title (under the search on a new line), not a card, so it reads
            as the item's and not as something to edit here. Specifications
            come only from a line confirmed with them: the item record holds
            none yet, so a line in Planning, saved or new, has none
            (spec/procurement/data.md, `item`). */}
        <Show when={shownItem()}>
          <dl class={styles.facts}>
            <dt>{t('tender.items.product-specifications')}</dt>
            <dd data-testid="tender-line-specifications">
              {state.line()?.productSpecifications?.trim() ||
                t('tender.items.no-specifications')}{' '}
              <SuppliersSeeThese />
            </dd>
          </dl>
        </Show>

        <Show when={showsLineLockedNotice(props.status())}>
          <Alert severity="neutral" testId="tender-line-locked-notice">
            {t('tender.items.locked-notice')}
          </Alert>
        </Show>
        <Show when={state.refusals.window}>
          {message => (
            <Alert severity="error" testId="tender-line-refusal">
              {message()}
            </Alert>
          )}
        </Show>

        <Show when={shownItem()}>
          <div class={styles.tray}>
            <div class={styles.column}>
              <LineQuantityCard
                state={state}
                totalFocus={focus.total}
                cardClass={styles.card}
              />
              <LineHistoryCards state={state} />
            </div>

            <div class={styles.column}>
              <InsetPanel class={styles.card}>
                <section class={styles.cardSection}>
                  <h3 class={styles.cardTitle}>
                    {t('tender.items.supply-conditions')}
                    <SuppliersSeeThese />
                  </h3>
                  <Show
                    when={state.fields().supplyConditions}
                    fallback={
                      <p
                        class={styles.bodyText}
                        data-testid="tender-line-supply-conditions"
                      >
                        {noteText(state.saved().supplyConditions)}
                      </p>
                    }
                  >
                    <TextArea
                      label={t('tender.items.supply-conditions')}
                      hideLabel
                      rows={8}
                      placeholder={t(
                        'tender.items.supply-conditions-placeholder'
                      )}
                      data-testid="tender-line-supply-conditions"
                      disabled={state.busy()}
                      value={state.draft.supplyConditions}
                      onInput={event =>
                        state.setSupplyConditions(event.currentTarget.value)
                      }
                    />
                  </Show>
                </section>
              </InsetPanel>
              <InsetPanel class={styles.card}>
                <section class={styles.cardSection}>
                  <h3 class={styles.cardTitle}>
                    {t('tender.items.internal-comment')}
                    <span
                      class={styles.teamOnly}
                      data-testid="tender-line-internal-tag"
                    >
                      <LockIcon aria-hidden="true" />
                      {t('tender.items.your-team-only')}
                    </span>
                  </h3>
                  <Show
                    when={state.fields().internalComment}
                    fallback={
                      <p
                        class={styles.bodyText}
                        data-testid="tender-line-internal-comment"
                      >
                        {noteText(state.saved().internalComment)}
                      </p>
                    }
                  >
                    <TextArea
                      label={t('tender.items.internal-comment')}
                      hideLabel
                      rows={5}
                      data-testid="tender-line-internal-comment"
                      ref={focus.internalComment.ref}
                      disabled={state.busy()}
                      value={state.draft.internalComment}
                      onInput={event =>
                        state.setInternalComment(event.currentTarget.value)
                      }
                    />
                  </Show>
                </section>
              </InsetPanel>
            </div>
          </div>
        </Show>
      </Stack>
    </Dialog>
  );
};

/**
 * The orange tag on what suppliers see: the item's specifications and the
 * supply conditions. Orange is kept for these; the internal comment's "Your
 * team only" is grey.
 */
const SuppliersSeeThese = () => (
  <span class={styles.suppliersTag} data-testid="tender-line-suppliers-see">
    <EyeIcon aria-hidden="true" />
    {t('tender.items.suppliers-see-these')}
  </span>
);
