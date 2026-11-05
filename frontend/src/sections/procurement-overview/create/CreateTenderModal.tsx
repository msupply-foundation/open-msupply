import { createSignal, Show, type Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { generateUUID } from '@/uuid';
import {
  graphqlFetch,
  isForbidden,
  missingPermissions,
  reportPermissionDenied,
} from '@/api/graphql';
import { t } from '@/intl';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Alert } from '@/ui/elements/feedback/Alert';
import { InfoTooltip } from '@/ui/elements/feedback/InfoTooltip';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { RadioGroup, type RadioOption } from '@/ui/elements/inputs/RadioGroup';
import { TextField } from '@/ui/elements/inputs/TextField';
import { Select, type SelectOption } from '@/ui/elements/selectors/Select';
import { createFocusTarget } from '@/ui/utils/createFocusTarget';
import { PlusCircleIcon } from '@/ui/icons';
import {
  canCreateTender,
  createTenderInput,
  EMPTY_CREATE_FORM,
  newTenderPath,
  type CreateTenderForm,
  type TenderMethodChoice,
  type TenderSourcing,
} from './createTender';
import { InsertTender } from './createTender.generated';

export interface CreateTenderModalProps {
  open: boolean;
  onClose: () => void;
}

// Mounted only while open, so each opening starts from the empty form.
export const CreateTenderModal: Component<CreateTenderModalProps> = props => (
  <Show when={props.open}>
    <Body onClose={props.onClose} />
  </Show>
);

// Built once: RadioGroup and Select key their rows by option object, so options
// rebuilt on every read would remount the control that was just used. The
// labels are getters, read in the control's JSX, so they follow the language.
const SOURCING_OPTIONS: RadioOption[] = [
  {
    value: 'COMPETITIVE',
    get label() {
      return t('label.competitive');
    },
    get description() {
      return t('tender.overview.sourcing-competitive-description');
    },
    testId: 'tender-sourcing-competitive',
  },
  {
    value: 'DIRECT_CONTRACTING',
    get label() {
      return t('tender.overview.sourcing-direct-option');
    },
    get description() {
      return t('tender.overview.sourcing-direct-description');
    },
    testId: 'tender-sourcing-direct',
  },
];

const METHOD_OPTIONS: SelectOption[] = [
  {
    value: 'RFQ',
    get label() {
      return t('tender.overview.method-rfq-long');
    },
  },
  {
    value: 'RFT',
    get label() {
      return t('tender.overview.method-rft-long');
    },
  },
];

const Body: Component<{ onClose: () => void }> = props => {
  const params = useParams<{ storeId: string }>();
  const navigate = useNavigate();
  const [form, setForm] = createSignal<CreateTenderForm>(EMPTY_CREATE_FORM);
  const [creating, setCreating] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal<string>();
  const descriptionFocus = createFocusTarget();

  const create = async () => {
    if (creating() || !canCreateTender(form())) return;
    setCreating(true);
    setErrorMessage(undefined);
    const result = await graphqlFetch(
      InsertTender,
      {
        storeId: params.storeId,
        input: createTenderInput(generateUUID(), form()),
      },
      { returnGraphqlErrors: true }
    );
    setCreating(false);
    if (result.kind === 'graphqlError') {
      if (isForbidden(result.errors)) {
        reportPermissionDenied(missingPermissions(result.errors));
        props.onClose();
        return;
      }
      setErrorMessage(
        `${t('tender.overview.create-failed')} ${result.message}`
      );
      return;
    }
    // A transport failure has already reached the global modal.
    if (result.kind !== 'success') return;
    const response = result.data.insertTender;
    if (response.__typename !== 'TenderNode') {
      // The server's rejection stays in the window.
      setErrorMessage(
        response.__typename === 'InsertTenderError'
          ? response.error.description
          : t('tender.overview.create-failed')
      );
      return;
    }
    props.onClose();
    navigate(newTenderPath(params.storeId, response.id));
  };

  return (
    <Dialog
      open
      testId="create-tender-modal"
      title={t('tender.overview.new-tender')}
      icon={<PlusCircleIcon />}
      width="form"
      closeButton
      dismissable={!creating()}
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
            disabled={!canCreateTender(form())}
            loading={creating()}
            onClick={() => void create()}
          >
            {t('button.create')}
          </Button>
        </>
      }
    >
      <Show when={errorMessage()}>
        {message => (
          <Alert severity="error" testId="create-tender-error">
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
          disabled={creating()}
          onInput={event =>
            setForm({ ...form(), description: event.currentTarget.value })
          }
        />
      </FieldRow>
      <FieldRow
        label={
          <>
            {t('tender.overview.sourcing-label')}
            <InfoTooltip text={t('tender.overview.create-sourcing-hint')} />
          </>
        }
        align="first-line"
      >
        <RadioGroup
          appearance="card"
          label={t('tender.overview.sourcing-label')}
          hideLabel
          options={SOURCING_OPTIONS}
          value={form().sourcing}
          disabled={creating()}
          // Switching mode drops a method chosen under the other one.
          onChange={value =>
            setForm({
              ...form(),
              sourcing: value as TenderSourcing,
              method: '',
            })
          }
        />
      </FieldRow>
      <FieldRow
        required={form().sourcing === 'COMPETITIVE'}
        readOnly={form().sourcing === 'DIRECT_CONTRACTING'}
        valueTestId="tender-method-direct"
        label={
          <>
            {t('label.method')}
            <InfoTooltip text={t('tender.overview.create-method-hint')} />
          </>
        }
      >
        <Show
          when={form().sourcing === 'COMPETITIVE'}
          fallback={t('label.direct-contracting')}
        >
          <Select
            label={t('label.method')}
            hideLabel
            testId="tender-method-select"
            options={METHOD_OPTIONS}
            value={form().method || undefined}
            placeholder={t('tender.overview.create-method-placeholder')}
            disabled={creating()}
            onValueChange={value =>
              setForm({ ...form(), method: value as TenderMethodChoice })
            }
          />
        </Show>
      </FieldRow>
    </Dialog>
  );
};
