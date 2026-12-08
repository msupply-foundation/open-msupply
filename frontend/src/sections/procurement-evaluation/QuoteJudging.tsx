import {
  createEffect,
  createSignal,
  For,
  on,
  onCleanup,
  onMount,
  Show,
  untrack,
  type JSX,
} from 'solid-js';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { IconButton } from '@/ui/elements/buttons/IconButton';
import { Popover } from '@/ui/elements/feedback/Popover';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import { Select } from '@/ui/elements/selectors/Select';
import {
  CheckIcon,
  CloseIcon,
  MessageSquareIcon,
  PlusCircleIcon,
  type IconProps,
} from '@/ui/icons';
import {
  appendCommonComment,
  commentRows,
  commonComments,
  decisionHint,
  decisionSelectOptions,
  decisionSelectValue,
  isLit,
  lineBreakCount,
  noteHoverText,
  verdictOptions,
  type DecisionOption,
  type EvaluationMode,
} from './judging';
import { decisionText, detailText, type LineQuote } from './linePage';
import { guardClickAway } from './clickAway';
import type { SourcingType } from './priceBlind';
import styles from './EvaluateLine.module.css';

/*
 * The line page's judging controls (spec/procurement/evaluation ui-surface
 * EV2 › decision, preferred and rank, evaluator comment): a quote's decision,
 * its preferred mark and its evaluator comment, each saved as it is made. They
 * read the quote from the page's store, so a save that comes back changes them
 * in place rather than rebuilding the row (kdd/solid-reactivity-pitfalls › No
 * remounts on interaction).
 */

/*
 * The Preferred star. TO-DO: the icon library has no star yet (a library gap,
 * reported on the PR); this stays local until `ui/icons` gains one.
 * Hugeicons StarIcon's outline; filled while lit.
 */
const StarIcon = (props: IconProps & { filled: boolean }) => (
  <svg
    width="1em"
    height="1em"
    viewBox="0 0 24 24"
    fill={props.filled ? 'currentColor' : 'none'}
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M13.7276 3.44418L15.4874 6.99288C15.7274 7.48687 16.3673 7.9607 16.9073 8.05143L20.0969 8.58575C22.1367 8.92853 22.6167 10.4206 21.1468 11.8925L18.6671 14.3927C18.2471 14.8161 18.0172 15.6327 18.1471 16.2175L18.8571 19.3125C19.417 21.7623 18.1271 22.71 15.9774 21.4296L12.9877 19.6452C12.4478 19.3226 11.5579 19.3226 11.0079 19.6452L8.01827 21.4296C5.8785 22.71 4.57865 21.7522 5.13859 19.3125L5.84851 16.2175C5.97849 15.6327 5.74852 14.8161 5.32856 14.3927L2.84884 11.8925C1.389 10.4206 1.85895 8.92853 3.89872 8.58575L7.08837 8.05143C7.61831 7.9607 8.25824 7.48687 8.49821 6.99288L10.258 3.44418C11.2179 1.51861 12.7777 1.51861 13.7276 3.44418Z" />
  </svg>
);

export interface QuoteDecisionProps {
  quote: LineQuote;
  mode: EvaluationMode;
  sourcingType: SourcingType;
  /** A narrow screen shows the decision as a single-select. */
  narrow: boolean;
  /** Why the decisions are disabled (`closed`): when evaluation opens. */
  reason: string | undefined;
  /** Resolves once the press has been answered, whether or not it took. */
  onPress: (option: DecisionOption) => Promise<void> | void;
  onSelect: (value: DecisionOption | '') => void;
  /** The decision cell's element, so the page can tell when the Acceptable?
   *  column is scrolled out of sight. */
  ref?: (el: HTMLElement) => void;
}

/**
 * The Acceptable? cell: a cross for Disqualified and a tick for Acceptable,
 * joined, one press each, their meaning on hover and to screen readers
 * (ui-surface EV2 › decision); a single-select on a narrow screen; disabled
 * with the reason before the response deadline; the decision as a word when
 * read only. A direct-contracting tender offers the tick only. The Preferred
 * star is Pref · Rank's (PreferredStar).
 */
export const QuoteDecision = (props: QuoteDecisionProps) => {
  const disabled = () => props.mode !== 'edit';
  return (
    <span
      class={styles.decision}
      ref={el => props.ref?.(el)}
      onClick={event => event.stopPropagation()}
    >
      <Show
        when={props.mode !== 'read'}
        fallback={<span>{decisionText(props.quote)}</span>}
      >
        <Show
          when={!props.narrow}
          fallback={
            <Select
              label={t('tender.evaluation.decision')}
              hideLabel
              size="small"
              testId="quote-decision-select"
              placeholder={t('tender.evaluation.not-decided')}
              options={decisionSelectOptions(props.sourcingType)}
              value={decisionSelectValue(props.quote)}
              clearable
              disabled={disabled()}
              onValueChange={value =>
                props.onSelect(value as DecisionOption | '')
              }
              onClear={() => props.onSelect('')}
            />
          }
        >
          <span
            role="group"
            class={styles.verdicts}
            aria-label={t('tender.evaluation.acceptable-question')}
            title={disabled() ? props.reason : undefined}
          >
            <For each={verdictOptions(props.sourcingType)}>
              {option => (
                <IconButton
                  data-testid={`quote-decision-${option.toLowerCase()}`}
                  class={styles.verdict}
                  data-verdict={option === 'ACCEPTABLE' ? 'accept' : 'reject'}
                  data-lit={isLit(props.quote, option) ? '' : undefined}
                  aria-pressed={isLit(props.quote, option)}
                  label={decisionHint(option)}
                  icon={option === 'ACCEPTABLE' ? <CheckIcon /> : <CloseIcon />}
                  bordered
                  size="small-field"
                  disabled={disabled()}
                  onClick={() => void props.onPress(option)}
                />
              )}
            </For>
          </span>
        </Show>
      </Show>
    </span>
  );
};

export interface PreferredStarProps {
  quote: LineQuote;
  /** Whether the star can be pressed; read only, it shows the mark alone. */
  editable: boolean;
  /** Its name beside it, as the quote details panel shows it. */
  labelled?: boolean;
  /** The mark waits on the server's answer to a press on the line: another
   *  quote may have been marked preferred (quoteChoices.ts). */
  waits?: boolean;
  onPress: () => Promise<void> | void;
}

/**
 * The Preferred star: boxed like the cross and tick, outlined until the quote
 * is preferred, filled once it is, named "Preferred" on hover and to screen
 * readers. Pressing it marks the quote preferred, or, lit, takes the mark off
 * (rules § judging a quote).
 */
export const PreferredStar = (props: PreferredStarProps) => {
  const lit = () => props.quote.isPreferred;
  return (
    <Show
      when={props.labelled}
      fallback={
        <IconButton
          data-testid="quote-decision-preferred"
          class={styles.star}
          data-lit={lit() ? '' : undefined}
          data-waits={props.waits ? '' : undefined}
          aria-busy={props.waits ? 'true' : undefined}
          aria-pressed={lit()}
          label={decisionHint('PREFERRED')}
          icon={<StarIcon filled={lit()} />}
          bordered
          size="small-field"
          disabled={!props.editable}
          onClick={() => void props.onPress()}
        />
      }
    >
      <Button
        variant="secondary"
        class={`${styles.star} ${styles.starLabelled}`}
        data-testid="quote-decision-preferred"
        data-lit={lit() ? '' : undefined}
        aria-pressed={lit()}
        icon={<StarIcon filled={lit()} />}
        disabled={!props.editable}
        onClick={() => void props.onPress()}
      >
        {decisionHint('PREFERRED')}
      </Button>
    </Show>
  );
};

export interface QuoteCommentProps {
  quote: LineQuote;
  editable: boolean;
  /** Saves the comment when the user leaves it, or picks a common one. */
  onSave: (text: string) => void;
  /** The row's control carries the test ids; the details panel's copy
   *  doesn't. */
  inRow?: boolean;
}

/**
 * The evaluator comment: typed in place, placeholder "Add a comment", saved
 * when the user leaves it; Add a common comment, at its end, adds one to the
 * end of it and saves. Growing to about eight lines while typed in, four at
 * rest. Read only, the comment as text.
 */
export const QuoteComment = (props: QuoteCommentProps) => {
  let field: HTMLTextAreaElement | undefined;
  const [focused, setFocused] = createSignal(false);
  // How many lines the text takes, measured from the box (wrapped lines
  // included), for its height only: the field's value is the DOM's own while
  // it is typed in, never written back from here.
  // The starting count, read once: the effect below follows later changes.
  const [textLines, setTextLines] = createSignal(
    untrack(() => lineBreakCount(props.quote.evaluatorComment))
  );
  const measure = () => {
    if (!field) return;
    const style = getComputedStyle(field);
    const lineHeight = parseFloat(style.lineHeight);
    if (!lineHeight) return;
    const padding =
      parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const rows = field.rows;
    field.rows = 1;
    const lines = Math.round((field.scrollHeight - padding) / lineHeight);
    field.rows = rows;
    setTextLines(lines);
  };
  onMount(() => requestAnimationFrame(measure));
  // A comment saved from elsewhere (the row, or the details panel) is
  // measured again.
  createEffect(
    on(
      () => props.quote.evaluatorComment,
      () => requestAnimationFrame(measure),
      { defer: true }
    )
  );
  const pickCommon = (common: string) => {
    const next = appendCommonComment(field?.value, common);
    if (field) field.value = next;
    measure();
    props.onSave(next);
  };
  const stop: JSX.EventHandler<HTMLElement, MouseEvent> = event =>
    event.stopPropagation();
  return (
    <Show
      when={props.editable}
      fallback={
        <span class={styles.commentText}>
          {props.inRow
            ? (props.quote.evaluatorComment ?? '')
            : detailText(props.quote.evaluatorComment)}
        </span>
      }
    >
      <span class={styles.comment} onClick={stop}>
        <TextArea
          ref={el => (field = el)}
          label={t('tender.evaluation.evaluator-comment')}
          hideLabel
          size="small"
          class={props.inRow ? styles.commentField : undefined}
          data-testid={props.inRow ? 'quote-evaluator-comment' : undefined}
          placeholder={t('tender.evaluation.comment-placeholder')}
          rows={commentRows(textLines(), focused())}
          value={props.quote.evaluatorComment ?? ''}
          onFocus={() => setFocused(true)}
          onInput={() => measure()}
          onBlur={event => {
            setFocused(false);
            props.onSave(event.currentTarget.value);
          }}
        />
        <Popover
          trigger={<PlusCircleIcon />}
          triggerLabel={t('tender.evaluation.add-common-comment')}
          triggerClass={styles.commonTrigger}
          triggerTestId={props.inRow ? 'quote-common-comment' : undefined}
          placement="bottom-end"
          closeOnClickInside
        >
          <span class={styles.commonList}>
            <For each={commonComments()}>
              {common => (
                <Button
                  variant="ghost"
                  size="small"
                  onClick={() => pickCommon(common)}
                >
                  {common}
                </Button>
              )}
            </For>
          </span>
        </Popover>
      </span>
    </Show>
  );
};

export interface QuoteNoteProps {
  quote: LineQuote;
  editable: boolean;
  /** Saves the comment when the user leaves it, or picks a common one. */
  onSave: (text: string) => void;
}

/** Marks a Note's trigger, so a press on another bid's Note opens its box
 *  rather than only closing this one. Its own attribute, not the test id, so
 *  renaming a test id can't change what the screen does. */
const NOTE_TRIGGER_ATTRIBUTE = 'data-evaluation-note';
const NOTE_TRIGGER_MARK = { [NOTE_TRIGGER_ATTRIBUTE]: '' };

const isNoteTrigger = (target: EventTarget | null): boolean =>
  target instanceof Element && !!target.closest(`[${NOTE_TRIGGER_ATTRIBUTE}]`);

/**
 * The Note cell (ui-surface EV2 › evaluator comment): an icon button,
 * outlined while the quote has no comment and filled once it has one, the
 * comment on hover. Pressing it opens a box below it with the comment, saved
 * when the user leaves it, and the common comments, each added to the end of
 * the comment and saved; the box stays open for another. Done saves and
 * closes it, as do X, Escape and a click away. A click away only closes it:
 * the click doesn't also open the bid's panel under it (clickAway.ts), while
 * a press on another bid's Note opens that bid's box. Read only, the comment
 * opens on hover alone.
 */
export const QuoteNote = (props: QuoteNoteProps) => {
  let field: HTMLTextAreaElement | undefined;
  let box: HTMLElement | undefined;
  const hasComment = () => !!props.quote.evaluatorComment?.trim();
  const pickCommon = (common: string) => {
    const next = appendCommonComment(field?.value, common);
    if (field) field.value = next;
    props.onSave(next);
  };
  let stopGuard: (() => void) | undefined;
  const opened = () => {
    requestAnimationFrame(() => field?.focus());
    stopGuard?.();
    stopGuard = guardClickAway(
      document,
      target => target instanceof Node && !!box?.contains(target),
      isNoteTrigger
    );
  };
  const closed = () => {
    stopGuard?.();
    stopGuard = undefined;
  };
  onCleanup(closed);
  const done = (close: () => void) => {
    if (field) props.onSave(field.value);
    close();
  };
  return (
    <span class={styles.note} onClick={event => event.stopPropagation()}>
      <Show
        when={props.editable}
        fallback={
          <Show when={hasComment()}>
            <Popover
              trigger={<MessageSquareIcon />}
              triggerLabel={noteHoverText(props.quote)}
              triggerClass={`${styles.noteTrigger} ${styles.noteFilled}`}
              triggerTestId="quote-evaluator-comment"
              placement="bottom-end"
              openOnHover
            >
              <span class={styles.noteText}>
                {props.quote.evaluatorComment}
              </span>
            </Popover>
          </Show>
        }
      >
        <Popover
          trigger={<MessageSquareIcon />}
          triggerLabel={noteHoverText(props.quote)}
          triggerClass={
            hasComment()
              ? `${styles.noteTrigger} ${styles.noteFilled}`
              : styles.noteTrigger
          }
          triggerProps={{
            title: noteHoverText(props.quote),
            ...NOTE_TRIGGER_MARK,
          }}
          triggerTestId="quote-evaluator-comment"
          placement="bottom-end"
          onOpen={opened}
          onClose={closed}
        >
          {close => (
            // The box is a div: the Popover's panel already is one, so block
            // content (Stack, HStack) is valid inside it.
            <Stack gap="sm" class={styles.noteBox} ref={el => (box = el)}>
              {/* The field's own label heads the box, with X at the end of
                  its row, so the box has one label and the field's name is
                  still "Evaluator comment". */}
              <TextArea
                ref={el => (field = el)}
                label={t('tender.evaluation.evaluator-comment')}
                labelInfo={
                  <span class={styles.noteClose}>
                    <IconButton
                      icon={<CloseIcon />}
                      label={t('button.close')}
                      size="small"
                      data-testid="quote-evaluator-comment-close"
                      onClick={() => close()}
                    />
                  </span>
                }
                size="small"
                rows={4}
                data-testid="quote-evaluator-comment-field"
                placeholder={t('tender.evaluation.comment-placeholder')}
                value={props.quote.evaluatorComment ?? ''}
                onBlur={event => props.onSave(event.currentTarget.value)}
              />
              <span class={styles.commonList}>
                <For each={commonComments()}>
                  {common => (
                    <Button
                      variant="ghost"
                      size="small"
                      data-testid="quote-common-comment"
                      icon={<PlusCircleIcon />}
                      onClick={() => pickCommon(common)}
                    >
                      {common}
                    </Button>
                  )}
                </For>
              </span>
              <HStack justify="end">
                <Button
                  variant="primary"
                  size="small"
                  data-testid="quote-evaluator-comment-done"
                  onClick={() => done(close)}
                >
                  {t('button.done')}
                </Button>
              </HStack>
            </Stack>
          )}
        </Popover>
      </Show>
    </span>
  );
};
