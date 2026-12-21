import { createSignal, Show, type JSX } from 'solid-js';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { PanelActions } from '@/ui/layout/Detail/PanelEdit';
import type { SaveOutcome } from '../shared/saveOutcome';
import { placeInCard } from './itemEditor';

/*
 * One group of an item's fields on its page (#3326): a flat panel with its
 * title and, while it is not being edited, an Edit button. Its owner swaps the
 * read-only facts for the fields while editing, and puts CardEditActions
 * under them. Each card is saved on its own, when the user confirms it.
 */
export const ItemCard = (props: {
  title: string;
  testId: string;
  /** Edit is offered (no card is being edited, this one has an editor). */
  canEdit: boolean;
  onEdit: () => void;
  /** Header actions besides Edit (a card whose rows are edited in dialogs). */
  actions?: JSX.Element;
  children: JSX.Element;
}) => (
  <section data-testid={props.testId}>
    <DetailCard
      title={props.title}
      surface="panel"
      actions={
        <>
          {props.actions}
          <Show when={props.canEdit}>
            <Button
              variant="ghost"
              size="small"
              aria-label={t('configure.items.edit-card', { card: props.title })}
              data-testid={`${props.testId}-edit`}
              onClick={() => props.onEdit()}
            >
              {t('button.edit')}
            </Button>
          </Show>
        </>
      }
    >
      {props.children}
    </DetailCard>
  </section>
);

/** The row under an open card editor: its banner (a rule about the whole
 *  record, or one the card has no field for), Cancel and Save. */
export const CardEditActions = (props: {
  testId: string;
  saving: boolean;
  canSave: boolean;
  error: string | undefined;
  onCancel: () => void;
  onSave: () => void;
}) => (
  <>
    <Show when={props.error}>
      <Alert severity="error" testId={`${props.testId}-error`}>
        {props.error}
      </Alert>
    </Show>
    <PanelActions>
      <Show when={!props.saving}>
        <CancelButton
          data-testid={`${props.testId}-cancel`}
          onClick={() => props.onCancel()}
        />
      </Show>
      <Button
        data-testid={`${props.testId}-save`}
        disabled={!props.canSave}
        loading={props.saving}
        onClick={() => props.onSave()}
      >
        {t('button.save')}
      </Button>
    </PanelActions>
  </>
);

/**
 * A card editor's error state: the message showing and where — beside one of
 * the card's own fields, or in its banner ('form').
 */
export const createCardError = <F extends string>(cardFields: readonly F[]) => {
  const [error, setError] = createSignal<
    { field: F | 'form'; message: string } | undefined
  >();
  return {
    errorOn: (field: F | 'form') =>
      error()?.field === field ? error()?.message : undefined,
    clear: () => setError(undefined),
    /** Clear the message when the field it is about changes. */
    touched: (fields: string[]) => {
      const field = error()?.field;
      if (field && field !== 'form' && fields.includes(field))
        setError(undefined);
    },
    /** Show a rejected save; true when the save went through. */
    show: <G extends string>(outcome: SaveOutcome<G>): boolean => {
      switch (outcome.kind) {
        case 'saved':
          return true;
        case 'rejected':
          setError({
            field: placeInCard(outcome.field, cardFields),
            message: t(outcome.messageKey),
          });
          return false;
        case 'rejected-unknown':
          setError({
            field: 'form',
            message: `${t('configure.items.error-saving')} ${outcome.description}`,
          });
          return false;
        case 'failed':
          // Already shown by the global modal; what was entered stays.
          return false;
      }
    },
  };
};
