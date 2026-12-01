import { Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { Stack } from '@/ui/layout/Stack/Stack';
import { createFocusTarget } from '@/ui/utils/createFocusTarget';
import { moveHint, moveTitle } from './itemsList';
import { createMoveWindow, type MoveWindowOptions } from './lineWindows';

// The Move window (spec/procurement/items ui-surface I1 § move window): the
// line to move the selected lines to, from 1 to the highest they fit at.
// Mounted only while open, with the lines as they were when it opened.
export const MoveLinesWindow: Component<MoveWindowOptions> = props => {
  const state = createMoveWindow(props);
  const focus = createFocusTarget();

  return (
    <Dialog
      open
      onClose={state.cancel}
      title={moveTitle(props.lines.length)}
      width="prose"
      testId="tender-items-move-window"
      initialFocus={focus}
      actions={
        <>
          <CancelButton
            data-testid="dialog-button-cancel"
            onClick={state.cancel}
          />
          <Button
            confirms="plain"
            data-testid="dialog-button-ok"
            loading={state.busy()}
            disabled={!state.canMove()}
            onClick={() => void state.move()}
          >
            {t('table.move')}
          </Button>
        </>
      }
    >
      <Stack gap="sm">
        <NumberField
          label={t('tender.items.to-line')}
          helperText={moveHint(state.max)}
          data-testid="tender-items-move-to"
          ref={focus.ref}
          value={state.to()}
          min={1}
          max={state.max}
          decimalLimit={0}
          onChange={state.setTo}
        />
        <Show when={state.refusal()}>
          {reason => <Alert severity="error">{reason()}</Alert>}
        </Show>
      </Stack>
    </Dialog>
  );
};
