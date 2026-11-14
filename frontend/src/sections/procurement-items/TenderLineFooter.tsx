import { Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import {
  CancelButton,
  DialogAddLineButton,
  DialogSaveButton,
  SaveAndNextButton,
} from '@/ui/elements/buttons/StandardButtons';
import type { LineAction, StepDirection } from './lineWindow';

export interface TenderLineFooterProps {
  /** The window adds a line rather than showing one. */
  isNew: boolean;
  /**
   * The action whose save is running: its button shows the spinner, and every
   * button that saves is disabled until it finishes.
   */
  running: LineAction | undefined;
  /** Add line can be chosen: an item is picked and nothing is sending. */
  canAdd: boolean;
  canStep: (direction: StepDirection) => boolean;
  step: (direction: StepDirection) => void;
  ok: () => void;
  cancel: () => void;
}

/**
 * The line window's footer (spec/procurement/items ui-surface I2), in the
 * standard dialog buttons (ui-standards › components, Modal footer button).
 * A new line: Cancel, Add line. An existing line: Cancel, Save & previous,
 * Save & next, Save; Save & previous and Save & next save the line and open
 * the line before or after it in the list as shown.
 *
 * Save & previous is a plain secondary Button: the library has no standard
 * button for it, and it claims no confirm role, so Enter never steps back
 * (spec/keyboard KB-E2). `data-no-confirm` tells the Dialog that is
 * deliberate.
 */
export const TenderLineFooter: Component<TenderLineFooterProps> = props => (
  <>
    <CancelButton data-testid="dialog-button-cancel" onClick={props.cancel} />
    <Show
      when={!props.isNew}
      fallback={
        <DialogAddLineButton
          data-testid="dialog-button-ok"
          disabled={!props.canAdd}
          loading={props.running === 'ok'}
          onClick={() => props.ok()}
        />
      }
    >
      <Button
        variant="secondary"
        data-testid="tender-line-previous"
        data-no-confirm=""
        disabled={!props.canStep('previous')}
        loading={props.running === 'previous'}
        onClick={() => props.step('previous')}
      >
        {t('button.save-and-previous')}
      </Button>
      <SaveAndNextButton
        data-testid="dialog-button-next-and-ok"
        disabled={!props.canStep('next')}
        loading={props.running === 'next'}
        onClick={() => props.step('next')}
      />
      <DialogSaveButton
        data-testid="dialog-button-ok"
        disabled={props.running !== undefined}
        loading={props.running === 'ok'}
        onClick={() => props.ok()}
      />
    </Show>
  </>
);
