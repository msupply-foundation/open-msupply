import { createSignal, Show, type JSX } from 'solid-js';
import { t } from '@/intl';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Button } from '@/ui/elements/buttons/Button';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { PanelActions } from '@/ui/layout/Detail/PanelEdit';
import type { SaveOutcome } from '../shared/saveOutcome';

/*
 * One card of a name's record page, edited in place: read-only facts until
 * Edit, then the card's fields with Cancel and Save under them. Save sends
 * only that card's fields; a rule the server names shows beside its field
 * when the field is on this card, else in the card's banner.
 */

/** A card's editing state: the draft (seeded when Edit is pressed), whether
 *  its save is in flight, and the message showing and where. */
export const createCardEditor = <D extends object, F extends string>(spec: {
  /** The card's fields a message can go beside; others go in the banner. */
  fields: readonly F[];
  /** The draft from the saved record. */
  start: () => D;
  /** Saves the draft; undefined when there is nothing to save. */
  save: (draft: D) => Promise<SaveOutcome<F | string> | undefined>;
  onSaved: () => void;
}) => {
  const [draft, setDraft] = createSignal<D | undefined>();
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: F | 'form'; message: string } | undefined
  >();

  const isOwnField = (field: string): field is F =>
    spec.fields.some(own => own === field);

  return {
    editing: () => draft() !== undefined,
    draft,
    saving,
    begin: () => {
      setError(undefined);
      setDraft(() => spec.start());
    },
    cancel: () => {
      setError(undefined);
      setDraft(undefined);
    },
    update: (patch: Partial<D>) => {
      const current = draft();
      if (!current) return;
      setDraft(() => ({ ...current, ...patch }));
      const field = error()?.field;
      if (field && field !== 'form' && field in patch) setError(undefined);
    },
    errorOn: (field: F | 'form') =>
      error()?.field === field ? error()?.message : undefined,
    save: async () => {
      const current = draft();
      if (!current || saving()) return;
      setSaving(true);
      setError(undefined);
      const outcome = await spec.save(current);
      setSaving(false);
      if (!outcome || outcome.kind === 'saved') {
        setDraft(undefined);
        if (outcome) spec.onSaved();
        return;
      }
      if (outcome.kind === 'rejected')
        setError({
          field: isOwnField(outcome.field) ? outcome.field : 'form',
          message: t(outcome.messageKey),
        });
      else if (outcome.kind === 'rejected-unknown')
        setError({
          field: 'form',
          message: `${t('configure.customers-suppliers.error.save')} ${outcome.description}`,
        });
      // 'failed': already shown by the global modal; the draft stays.
    },
  };
};

export const NameCard = (props: {
  title: string;
  /** The card's test id; its Edit, Cancel, Save and banner take
   *  `<testId>-edit` and so on. */
  testId: string;
  editing: boolean;
  saving: boolean;
  canSave?: boolean;
  /** Edit is offered (not on a deleted name, say). */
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
      <Show when={!props.editing && props.canEdit !== false}>
        <Button
          variant="secondary"
          size="small"
          data-testid={`${props.testId}-edit`}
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
        <Show when={!props.saving}>
          <Button
            variant="secondary"
            data-testid={`${props.testId}-cancel`}
            onClick={() => props.onCancel()}
          >
            {t('button.cancel')}
          </Button>
        </Show>
        <Button
          data-testid={`${props.testId}-save`}
          loading={props.saving}
          disabled={props.canSave === false}
          onClick={() => props.onSave()}
        >
          {t('button.save')}
        </Button>
      </PanelActions>
    </Show>
  </DetailCard>
);
