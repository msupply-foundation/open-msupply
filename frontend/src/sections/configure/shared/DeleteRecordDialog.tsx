import { Show } from 'solid-js';
import { t } from '@/intl';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { HelpIcon } from '@/ui/icons';

/*
 * Deleting a central record from a Configure list (#3326) — for the few the
 * server deletes outright (abbreviations, diagnoses not in use); most are made
 * inactive instead. The standard "Are you sure?" confirmation, except that it
 * stays open while the delete is in flight and, when the server refuses (a
 * diagnosis on prescriptions), shows why in its banner rather than closing.
 *
 * The list opens it in place of its edit dialog (never on top of it, so the
 * shared footer ids are in the document once), owns the delete call, and
 * closes it on success — closing and the list refreshing is the confirmation.
 */
export const DeleteRecordDialog = (props: {
  /** What will be deleted, already translated ("Delete “bd”?"). */
  message: string;
  deleting: boolean;
  /** The refusal, already translated. */
  error?: string | undefined;
  /** The banner's test id. */
  errorTestId: string;
  onConfirm: () => void;
  onClose: () => void;
}) => (
  <Dialog
    open
    testId="confirmation-modal"
    icon={<HelpIcon />}
    title={t('heading.are-you-sure')}
    description={props.message}
    // No Escape exit while the delete is in flight.
    dismissable={!props.deleting}
    onClose={props.onClose}
    actionsLead={
      <Show when={props.error}>
        <Alert severity="error" testId={props.errorTestId}>
          {props.error}
        </Alert>
      </Show>
    }
    actions={
      <>
        <Show when={!props.deleting}>
          <CancelButton
            data-testid="dialog-button-cancel"
            onClick={props.onClose}
          />
        </Show>
        <Button
          variant="danger"
          confirms="plain"
          data-testid="confirmation-modal-ok"
          loading={props.deleting}
          // A refused delete can't be retried into success: Cancel closes.
          disabled={!!props.error}
          onClick={props.onConfirm}
        >
          {t('button.delete')}
        </Button>
      </>
    }
  />
);
