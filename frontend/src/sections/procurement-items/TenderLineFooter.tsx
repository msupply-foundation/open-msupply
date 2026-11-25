import { Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import {
  CancelButton,
  DialogSaveButton,
  SaveAndNextButton,
} from '@/ui/elements/buttons/StandardButtons';
import { ChevronLeftIcon } from '@/ui/icons';
import type { LineAction, StepDirection } from './lineWindow';

export interface TenderLineFooterProps {
  /** The window adds a line rather than showing one. */
  isNew: boolean;
  /**
   * The action whose save is running: its button shows the spinner, and every
   * button that saves is disabled until it finishes.
   */
  running: LineAction | undefined;
  /** A new line can be saved: an item is picked and nothing is sending. */
  canAdd: boolean;
  canStep: (direction: StepDirection) => boolean;
  step: (direction: StepDirection) => void;
  ok: () => void;
  cancel: () => void;
}

/**
 * The line window's footer (spec/procurement/items ui-surface I2), in the
 * standard dialog buttons (ui-standards › components, Modal footer button):
 * Cancel, Save, Save & next. Save & next saves the line and opens the line
 * after it in the list as shown, or, on a new line, clears the window for the
 * next item.
 */
export const TenderLineFooter: Component<TenderLineFooterProps> = props => (
  <>
    <CancelButton data-testid="dialog-button-cancel" onClick={props.cancel} />
    <DialogSaveButton
      data-testid="dialog-button-ok"
      disabled={props.isNew ? !props.canAdd : props.running !== undefined}
      loading={props.running === 'ok'}
      onClick={() => props.ok()}
    />
    <SaveAndNextButton
      data-testid="dialog-button-next-and-ok"
      disabled={!props.canStep('next')}
      loading={props.running === 'next'}
      onClick={() => props.step('next')}
    />
  </>
);

/**
 * Save & previous, at the footer's start, away from the main actions: only on
 * a line already on the tender with a line before it, hidden rather than
 * disabled on the first.
 *
 * A plain ghost Button: the library has no standard button for it, and it
 * claims no confirm role, so Enter never steps back (spec/keyboard KB-E2).
 * `data-no-confirm` tells the Dialog that is deliberate.
 */
export const TenderLineFooterLead: Component<
  Pick<TenderLineFooterProps, 'running' | 'canStep' | 'step'> & {
    /** The window is on a line with a line before it in the list as shown. */
    hasPrevious: boolean;
  }
> = props => (
  <Show when={props.hasPrevious}>
    <Button
      variant="ghost"
      icon={<ChevronLeftIcon />}
      data-testid="tender-line-previous"
      data-no-confirm=""
      disabled={!props.canStep('previous')}
      loading={props.running === 'previous'}
      onClick={() => props.step('previous')}
    >
      {t('button.save-and-previous')}
    </Button>
  </Show>
);
