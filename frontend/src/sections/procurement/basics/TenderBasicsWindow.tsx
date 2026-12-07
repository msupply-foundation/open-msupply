import {
  createMemo,
  createResource,
  createSignal,
  Show,
  untrack,
  type Component,
} from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Alert } from '@/ui/elements/feedback/Alert';
import { InfoTooltip } from '@/ui/elements/feedback/InfoTooltip';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextField } from '@/ui/elements/inputs/TextField';
import { Select } from '@/ui/elements/selectors/Select';
import { createFormValidation } from '@/ui/layout/Form/formValidation';
import { createFocusTarget } from '@/ui/utils/createFocusTarget';
import { EditIcon, PlusCircleIcon } from '@/ui/icons';
import {
  basicsChanged,
  basicsErrors,
  EMPTY_BASICS,
  methodOptions,
  type MethodChoice,
  type TenderBasics,
} from './tenderBasics';
import { TenderInvitedSupplierCount } from './tenderBasics.generated';

export type BasicsSaveResult =
  { saved: true } | { saved: false; message?: string };

export interface TenderBasicsWindowProps {
  open: boolean;
  /** The tender being edited, as Edit tender. Absent for New tender. */
  editing?: { storeId: string; tenderId: string; basics: TenderBasics };
  onClose: () => void;
  /**
   * Saves the description and method. A rejection's message stays in the
   * window; a transport failure has already reached the global modal, so it
   * carries none, and the window stays open either way.
   */
  onSave: (form: TenderBasics) => Promise<BasicsSaveResult>;
}

/**
 * The New tender and Edit tender window (spec/procurement/overview S2): the
 * description and the Method choice, asked once. Mounted only while open, so
 * each opening starts from the empty form or the tender's own values.
 */
export const TenderBasicsWindow: Component<TenderBasicsWindowProps> = props => (
  <Show when={props.open}>
    <Body {...props} />
  </Show>
);

const Body: Component<TenderBasicsWindowProps> = props => {
  // The values the window opens with; later changes to the tender don't
  // reset what the user is typing.
  const start = untrack(() => props.editing?.basics) ?? EMPTY_BASICS;
  const [form, setForm] = createSignal<TenderBasics>(start);
  const [saving, setSaving] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal<string>();
  const descriptionFocus = createFocusTarget();
  const validation = createFormValidation(() => basicsErrors(form()));

  // Fetched as the window opens, under the already-open Plan tab: read
  // through `.state`, never suspending.
  const [supplierCount] = createResource(
    () => props.editing?.tenderId,
    async tenderId => {
      const result = await graphqlFetch(TenderInvitedSupplierCount, {
        storeId: untrack(() => props.editing?.storeId) ?? '',
        tenderId,
      });
      return result.kind === 'success' &&
        result.data.tenderSuppliers.__typename === 'TenderSupplierConnector'
        ? result.data.tenderSuppliers.totalCount
        : 0;
    }
  );
  // Counts as 0 until the count arrives, or if fetching it fails, so Direct
  // contracting stays open then. The server refuses the change while more
  // than one supplier is invited, and the window shows its message.
  const invited = () =>
    supplierCount.state === 'ready' || supplierCount.state === 'refreshing'
      ? (supplierCount.latest ?? 0)
      : 0;
  // Rebuilt only when the count arrives: Select keys its rows by option.
  const options = createMemo(() => methodOptions(invited()));

  const save = async () => {
    if (saving()) return;
    validation.arm();
    if (!validation.valid()) return;
    if (props.editing && !basicsChanged(start, form())) {
      props.onClose();
      return;
    }
    setSaving(true);
    setErrorMessage(undefined);
    const result = await props.onSave(form());
    setSaving(false);
    if (result.saved) props.onClose();
    else setErrorMessage(result.message);
  };

  return (
    <Dialog
      open
      testId={props.editing ? 'edit-tender-modal' : 'create-tender-modal'}
      title={
        props.editing
          ? t('tender.overview.edit-tender')
          : t('tender.overview.new-tender')
      }
      icon={props.editing ? <EditIcon /> : <PlusCircleIcon />}
      width="form"
      closeButton
      dismissable={!saving()}
      initialFocus={descriptionFocus}
      onClose={props.onClose}
      actions={
        <>
          <CancelButton
            data-testid="dialog-button-cancel"
            onClick={props.onClose}
          />
          <Button
            variant="primary"
            confirms="plain"
            data-testid="dialog-button-ok"
            loading={saving()}
            onClick={() => void save()}
          >
            {props.editing ? t('button.save') : t('button.create')}
          </Button>
        </>
      }
    >
      <Show when={errorMessage()}>
        {message => (
          <Alert severity="error" testId="tender-basics-error">
            {message()}
          </Alert>
        )}
      </Show>
      <FieldRow
        required
        label={
          <>
            {t('label.description')}
            <InfoTooltip text={t('tender.overview.create-description-hint')} />
          </>
        }
      >
        <TextField
          label={t('label.description')}
          hideLabel
          data-testid="tender-description-input"
          ref={descriptionFocus.ref}
          value={form().description}
          placeholder={t('tender.overview.create-description-placeholder')}
          helperText={t('tender.overview.create-description-helper')}
          error={validation.errorFor('description')}
          disabled={saving()}
          onInput={event =>
            setForm({ ...form(), description: event.currentTarget.value })
          }
        />
      </FieldRow>
      <FieldRow
        required
        label={
          <>
            {t('label.method')}
            <InfoTooltip text={t('tender.overview.method-hint')} />
          </>
        }
      >
        <Select
          label={t('label.method')}
          hideLabel
          testId="tender-method-select"
          options={options()}
          value={form().method || undefined}
          placeholder={t('tender.overview.create-method-placeholder')}
          error={validation.errorFor('method')}
          disabled={saving()}
          onValueChange={value =>
            setForm({ ...form(), method: value as MethodChoice })
          }
        />
      </FieldRow>
    </Dialog>
  );
};
