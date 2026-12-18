import { createSignal, Show } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Button } from '@/ui/elements/buttons/Button';
import {
  CancelButton,
  SaveButton,
} from '@/ui/elements/buttons/StandardButtons';
import { TextField } from '@/ui/elements/inputs/TextField';
import { Select } from '@/ui/elements/selectors/Select';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { PanelActions } from '@/ui/layout/Detail/PanelEdit';
import { Property, PropertyList, Unset } from '@/ui/layout/Detail/PropertyList';
import { EditIcon } from '@/ui/icons';
import { UpdateCentralUser } from './users.generated';
import {
  canSaveDetails,
  detailsChanged,
  detailsDraftFrom,
  languageLabel,
  LANGUAGES,
  updateDetailsInput,
  updateUserOutcome,
  type DetailsDraft,
  type Language,
  type User,
  type UserField,
} from './userEditor';

/*
 * A user's Details panel (#3326): who they are, edited in place — Edit turns
 * the facts into fields, Save sends what changed. A protected user's details
 * are read-only (the page says why).
 */
export const UserDetailsCard = (props: {
  storeId: string;
  user: User;
  onSaved: () => void;
}) => {
  // undefined = showing the facts; a draft = editing.
  const [draft, setDraft] = createSignal<DetailsDraft | undefined>();
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: UserField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: UserField | 'form') =>
    error()?.field === field ? error()?.message : undefined;

  const update = (patch: Partial<DetailsDraft>) => {
    const current = draft();
    if (!current) return;
    setDraft({ ...current, ...patch });
    const field = error()?.field;
    if (field && field !== 'form' && field in patch) setError(undefined);
  };
  const edit = () => {
    setError(undefined);
    setDraft(detailsDraftFrom(props.user));
  };
  const cancel = () => {
    setError(undefined);
    setDraft(undefined);
  };

  const canSave = () => {
    const current = draft();
    return (
      !!current &&
      canSaveDetails(current) &&
      detailsChanged(props.user, current)
    );
  };

  const save = async () => {
    const current = draft();
    if (saving() || !current || !canSave()) return;
    setSaving(true);
    setError(undefined);
    const outcome = updateUserOutcome(
      await graphqlFetch(UpdateCentralUser, {
        storeId: props.storeId,
        input: updateDetailsInput(props.user, current),
      })
    );
    setSaving(false);
    switch (outcome.kind) {
      case 'saved':
        setDraft(undefined);
        props.onSaved();
        return;
      case 'rejected':
        setError({ field: outcome.field, message: t(outcome.messageKey) });
        return;
      case 'rejected-unknown':
        setError({
          field: 'form',
          message: `${t('configure.users.error.saving')} ${outcome.description}`,
        });
        return;
      case 'failed':
        return;
    }
  };

  const text = (value: string | null) => (
    <Show when={value} fallback={<Unset />}>
      {value}
    </Show>
  );

  return (
    <DetailCard
      title={t('label.details')}
      surface="panel"
      testId="user-details-card"
      actions={
        <Show when={!props.user.isProtected && !draft()}>
          <Button
            variant="secondary"
            size="small"
            icon={<EditIcon />}
            data-testid="user-details-edit"
            onClick={edit}
          >
            {t('button.edit')}
          </Button>
        </Show>
      }
    >
      <Show
        when={draft()}
        fallback={
          <PropertyList columns={2}>
            <Property label={t('configure.users.username')}>
              {props.user.username}
            </Property>
            <Property label={t('label.first-name')}>
              {text(props.user.firstName)}
            </Property>
            <Property label={t('label.last-name')}>
              {text(props.user.lastName)}
            </Property>
            <Property label={t('label.email')}>
              {text(props.user.email)}
            </Property>
            <Property label={t('label.phone')}>
              {text(props.user.phoneNumber)}
            </Property>
            <Property label={t('label.job-title')}>
              {text(props.user.jobTitle)}
            </Property>
            <Property label={t('configure.users.language')}>
              {languageLabel(props.user.language)}
            </Property>
          </PropertyList>
        }
      >
        {current => (
          <>
            <PropertyList editing>
              <Property label={t('configure.users.username')}>
                <TextField
                  label={t('configure.users.username')}
                  hideLabel
                  required
                  width="full"
                  autocomplete="off"
                  data-testid="user-username-input"
                  errorTestId="user-username-error"
                  disabled={saving()}
                  value={current().username}
                  error={errorOn('username')}
                  onInput={e => update({ username: e.currentTarget.value })}
                />
              </Property>
              <Property label={t('label.first-name')}>
                <TextField
                  label={t('label.first-name')}
                  hideLabel
                  width="full"
                  data-testid="user-first-name-input"
                  disabled={saving()}
                  value={current().firstName}
                  onInput={e => update({ firstName: e.currentTarget.value })}
                />
              </Property>
              <Property label={t('label.last-name')}>
                <TextField
                  label={t('label.last-name')}
                  hideLabel
                  width="full"
                  data-testid="user-last-name-input"
                  disabled={saving()}
                  value={current().lastName}
                  onInput={e => update({ lastName: e.currentTarget.value })}
                />
              </Property>
              <Property label={t('label.email')}>
                <TextField
                  label={t('label.email')}
                  hideLabel
                  width="full"
                  type="email"
                  data-testid="user-email-input"
                  disabled={saving()}
                  value={current().email}
                  onInput={e => update({ email: e.currentTarget.value })}
                />
              </Property>
              <Property label={t('label.phone')}>
                <TextField
                  label={t('label.phone')}
                  hideLabel
                  width="full"
                  type="tel"
                  data-testid="user-phone-input"
                  disabled={saving()}
                  value={current().phoneNumber}
                  onInput={e => update({ phoneNumber: e.currentTarget.value })}
                />
              </Property>
              <Property label={t('label.job-title')}>
                <TextField
                  label={t('label.job-title')}
                  hideLabel
                  width="full"
                  data-testid="user-job-title-input"
                  disabled={saving()}
                  value={current().jobTitle}
                  onInput={e => update({ jobTitle: e.currentTarget.value })}
                />
              </Property>
              <Property label={t('configure.users.language')}>
                <Select
                  label={t('configure.users.language')}
                  hideLabel
                  width="full"
                  testId="user-language-select"
                  disabled={saving()}
                  options={LANGUAGES}
                  value={current().language}
                  onValueChange={value => {
                    const language = LANGUAGES.find(
                      option => option.value === value
                    )?.value;
                    if (language)
                      update({ language: language satisfies Language });
                  }}
                />
              </Property>
            </PropertyList>
            <Show when={errorOn('form')}>
              {message => (
                <Alert severity="error" testId="user-details-error">
                  {message()}
                </Alert>
              )}
            </Show>
            <PanelActions>
              <Show when={!saving()}>
                <CancelButton
                  data-testid="user-details-cancel"
                  onClick={cancel}
                />
              </Show>
              <SaveButton
                collapsible={false}
                data-testid="user-details-save"
                disabled={!canSave()}
                loading={saving()}
                onClick={() => void save()}
              />
            </PanelActions>
          </>
        )}
      </Show>
    </DetailCard>
  );
};
