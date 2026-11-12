import {
  createEffect,
  createSignal,
  For,
  on,
  onMount,
  Show,
  untrack,
  type JSX,
} from 'solid-js';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { CheckboxButton } from '@/ui/elements/buttons/CheckboxButton';
import { IconButton } from '@/ui/elements/buttons/IconButton';
import { Popover } from '@/ui/elements/feedback/Popover';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { Select } from '@/ui/elements/selectors/Select';
import { PlusCircleIcon, type IconProps } from '@/ui/icons';
import {
  appendCommonComment,
  commentRows,
  commonComments,
  decisionOptionText,
  decisionSelectOptions,
  decisionSelectValue,
  isLit,
  lineBreakCount,
  type DecisionOption,
  type EvaluationMode,
} from './judging';
import { decisionText, detailText, type LineQuote } from './linePage';
import type { SourcingType } from './priceBlind';
import styles from './EvaluateLine.module.css';

/*
 * The line page's judging controls (spec/procurement/evaluation ui-surface
 * EV2 › decision, evaluator comment): a quote's decision and its evaluator
 * comment, each saved as it is made. They read the quote from the page's
 * store, so a save that comes back changes them in place rather than
 * rebuilding the row (kdd/solid-reactivity-pitfalls › No remounts on
 * interaction).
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
  /** The decision cell's element, so the page can tell when the Decision
   *  column is scrolled out of sight. */
  ref?: (el: HTMLElement) => void;
}

/**
 * The Decision cell: Disqualified and Acceptable joined, then the Preferred
 * star, one press each; a single-select on a narrow screen; disabled with the
 * reason before the response deadline; the decision as a word when read
 * only. A direct-contracting tender offers Acceptable only.
 */
export const QuoteDecision = (props: QuoteDecisionProps) => {
  const disabled = () => props.mode !== 'edit';
  const toggles = () =>
    decisionSelectOptions(props.sourcingType)
      .map(option => option.value)
      .filter(option => option !== 'PREFERRED');
  const offersStar = () =>
    decisionSelectOptions(props.sourcingType).some(
      option => option.value === 'PREFERRED'
    );
  // The native checkbox inside a toggle flips itself on a click, and Solid
  // writes `checked` back only when the quote changes. A press that changes
  // nothing (rejected, failed, or answered with the same marks) would leave
  // the input flipped while the toggle shows the old state, so once a press is
  // answered every input is set from the quote as it now stands.
  let toggleBox: HTMLElement | undefined;
  const resync = () => {
    const options = toggles();
    toggleBox
      ?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
      .forEach((input, index) => {
        const option = options[index];
        if (option) input.checked = isLit(props.quote, option);
      });
  };
  const press = (option: DecisionOption) =>
    void Promise.resolve(props.onPress(option)).finally(resync);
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
            class={styles.decisionGroup}
            aria-label={t('tender.evaluation.decision')}
            title={disabled() ? props.reason : undefined}
          >
            <span class={styles.decisionToggles} ref={el => (toggleBox = el)}>
              <For each={toggles()}>
                {option => (
                  <CheckboxButton
                    class={styles.toggle}
                    data-testid={`quote-decision-${option.toLowerCase()}`}
                    checked={isLit(props.quote, option)}
                    disabled={disabled()}
                    onChange={() => press(option)}
                  >
                    {decisionOptionText(option)}
                  </CheckboxButton>
                )}
              </For>
            </span>
            <Show when={offersStar()}>
              <IconButton
                data-testid="quote-decision-preferred"
                class={styles.star}
                data-lit={isLit(props.quote, 'PREFERRED') ? '' : undefined}
                aria-pressed={isLit(props.quote, 'PREFERRED')}
                label={decisionOptionText('PREFERRED')}
                icon={<StarIcon filled={isLit(props.quote, 'PREFERRED')} />}
                disabled={disabled()}
                onClick={() => press('PREFERRED')}
              />
            </Show>
          </span>
        </Show>
      </Show>
    </span>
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
