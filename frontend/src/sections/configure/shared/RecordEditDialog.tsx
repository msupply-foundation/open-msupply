import { Show, type JSX } from 'solid-js';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Stack } from '@/ui/layout/Stack/Stack';
import {
  CancelButton,
  DialogSaveButton,
} from '@/ui/elements/buttons/StandardButtons';

/*
 * The add/edit dialog of a Configure list (#3326): a short record's fields,
 * saved when the user confirms. The dialog contract the app's other editors
 * keep (campaigns' CampaignEditModal): it stays open while the save is in
 * flight with Save busy, closes on success — closing and the list refreshing
 * is the confirmation, no toast — and stays open on a rejection with what was
 * entered kept. A rule about one field shows beside that field (the list
 * passes it to the field's `error`); `error` here is the banner for a rule
 * about the whole record.
 *
 * The list owns its fields — each one an explicit component in `children` —
 * and its draft; this owns only the frame.
 */
export interface RecordEditDialogProps {
  title: string;
  /** The dialog's test id; its fields carry their own. */
  testId: string;
  saving: boolean;
  /** Save is inert until the draft could be saved (a name entered). */
  canSave: boolean;
  /** The banner message, already translated. */
  error?: string | undefined;
  /** The banner's test id. */
  errorTestId: string;
  onSave: () => void;
  onClose: () => void;
  children: JSX.Element;
}

export const RecordEditDialog = (props: RecordEditDialogProps) => (
  <Dialog
    open
    testId={props.testId}
    title={props.title}
    // No Escape exit while the save is in flight.
    dismissable={!props.saving}
    onClose={props.onClose}
    width="prose"
    actionsLead={
      <Show when={props.error}>
        <Alert severity="error" testId={props.errorTestId}>
          {props.error}
        </Alert>
      </Show>
    }
    actions={
      <>
        <Show when={!props.saving}>
          <CancelButton
            data-testid="dialog-button-cancel"
            onClick={props.onClose}
          />
        </Show>
        <DialogSaveButton
          data-testid="dialog-button-save"
          disabled={!props.canSave}
          loading={props.saving}
          onClick={props.onSave}
        />
      </>
    }
  >
    <Stack>{props.children}</Stack>
  </Dialog>
);
