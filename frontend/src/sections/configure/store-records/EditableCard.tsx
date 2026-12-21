import { Show, type JSX } from 'solid-js';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { Alert } from '@/ui/elements/feedback/Alert';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { PanelActions } from '@/ui/layout/Detail/PanelEdit';
import { EditIcon } from '@/ui/icons';

/*
 * One panel of the store page, edited in place: Edit in its header opens its
 * fields, and Cancel or Save under them closes them again. Saved when the
 * user presses Save (no shared change bar in this pass). A rule about the
 * panel as a whole shows in the banner above its actions; a rule about one
 * field shows beside that field, which the owner places.
 *
 * The owner holds the draft and renders the panel's body for both states, so
 * each panel's fields stay explicit components.
 */
export const EditableCard = (props: {
  title: string;
  /** The panel's test id; Edit, Save, Cancel and the banner derive theirs:
   *  `<testId>-edit`, `-save`, `-cancel`, `-error`. */
  testId: string;
  editing: boolean;
  saving: boolean;
  /** Save is inert until the draft changes something. */
  canSave: boolean;
  /** Edit is held back while the record is still loading. */
  canEdit?: boolean;
  /** The banner message, already translated. */
  error?: string | undefined;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  children: JSX.Element;
}) => (
  <DetailCard
    title={props.title}
    surface="panel"
    testId={props.testId}
    actions={
      <Show when={!props.editing}>
        <Button
          variant="secondary"
          size="small"
          icon={<EditIcon />}
          data-testid={`${props.testId}-edit`}
          disabled={props.canEdit === false}
          onClick={() => props.onEdit()}
        >
          {t('button.edit')}
        </Button>
      </Show>
    }
  >
    {props.children}
    <Show when={props.editing}>
      <Show when={props.error}>
        <Alert severity="error" testId={`${props.testId}-error`}>
          {props.error}
        </Alert>
      </Show>
      <PanelActions>
        <Button
          variant="secondary"
          data-testid={`${props.testId}-cancel`}
          disabled={props.saving}
          onClick={() => props.onCancel()}
        >
          {t('button.cancel')}
        </Button>
        <Button
          data-testid={`${props.testId}-save`}
          disabled={!props.canSave}
          loading={props.saving}
          onClick={() => props.onSave()}
        >
          {t('button.save')}
        </Button>
      </PanelActions>
    </Show>
  </DetailCard>
);
