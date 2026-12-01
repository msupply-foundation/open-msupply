import { For, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { Stack } from '@/ui/layout/Stack/Stack';
import { Text } from '@/ui/elements/typography/Text';
import { HelpIcon } from '@/ui/icons';
import { deleteListing, deleteTitle, type TenderLine } from './itemsList';
import { createDeleteWindow, type DeleteWindowOptions } from './lineWindows';

export interface DeleteLinesWindowProps extends DeleteWindowOptions {
  /** The lines to delete, as they were when the window opened. */
  lines: TenderLine[];
}

// The Delete window (spec/procurement/items ui-surface I1 § delete window): a
// confirmation listing each line to be deleted, Delete marked as destructive.
// It waits on the server, so it is composed on Dialog as the library's phased
// confirmation is: busy while deleting, and a refusal shown in the window.
export const DeleteLinesWindow: Component<DeleteLinesWindowProps> = props => {
  const state = createDeleteWindow(props);

  return (
    <Dialog
      open
      onClose={state.cancel}
      icon={<HelpIcon />}
      title={deleteTitle(props.lines.length)}
      width="prose"
      testId="tender-items-delete-window"
      actions={
        <>
          <CancelButton
            data-testid="dialog-button-cancel"
            onClick={state.cancel}
          />
          <Button
            variant="danger"
            confirms="plain"
            data-testid="confirmation-modal-ok"
            loading={state.busy()}
            onClick={() => void state.remove()}
          >
            {t('button.delete')}
          </Button>
        </>
      }
    >
      <Stack gap="sm">
        <For each={deleteListing(props.lines)}>
          {line => <Text>{line}</Text>}
        </For>
        <Show when={state.refusals().length > 0}>
          <Alert severity="error">
            <For each={state.refusals()}>{reason => <Text>{reason}</Text>}</For>
          </Alert>
        </Show>
      </Stack>
    </Dialog>
  );
};
