import { createSignal, Show } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Text } from '@/ui/elements/typography/Text';
import { DeleteCentralLocationType } from './locationTypes.generated';
import {
  deleteLocationTypeOutcome,
  type LocationType,
} from './locationTypeEditor';

/*
 * Confirms deleting a location type, then deletes it. Not the library's
 * ConfirmDialog: that closes on confirm, and the server can refuse the delete
 * (CentralLocationTypeInUse) — the refusal shows here, in the dialog's banner,
 * with the dialog left open so the user reads why.
 */
export const LocationTypeDeleteDialog = (props: {
  storeId: string;
  locationType: LocationType;
  onClose: () => void;
  onDeleted: () => void;
}) => {
  const [deleting, setDeleting] = createSignal(false);
  const [error, setError] = createSignal<string | undefined>();

  const remove = async () => {
    if (deleting()) return;
    setDeleting(true);
    setError(undefined);
    const outcome = deleteLocationTypeOutcome(
      await graphqlFetch(DeleteCentralLocationType, {
        storeId: props.storeId,
        id: props.locationType.id,
      })
    );
    setDeleting(false);
    switch (outcome.kind) {
      case 'saved':
        props.onDeleted();
        return;
      case 'rejected':
        setError(t(outcome.messageKey));
        return;
      case 'rejected-unknown':
        setError(
          `${t('configure.location-types.error-deleting')} ${outcome.description}`
        );
        return;
      case 'failed':
        return;
    }
  };

  return (
    <Dialog
      open
      testId="location-type-delete-modal"
      title={t('configure.location-types.delete-title')}
      dismissable={!deleting()}
      onClose={props.onClose}
      width="prose"
      actionsLead={
        <Show when={error()}>
          <Alert severity="error" testId="location-type-delete-error">
            {error()}
          </Alert>
        </Show>
      }
      actions={
        <>
          <Show when={!deleting()}>
            <CancelButton
              data-testid="dialog-button-cancel"
              onClick={props.onClose}
            />
          </Show>
          <Button
            variant="danger"
            data-testid="location-type-delete-confirm"
            loading={deleting()}
            disabled={error() !== undefined}
            onClick={() => void remove()}
          >
            {t('button.delete')}
          </Button>
        </>
      }
    >
      <Text>
        {t('configure.location-types.delete-message', {
          name: props.locationType.name,
        })}
      </Text>
    </Dialog>
  );
};
