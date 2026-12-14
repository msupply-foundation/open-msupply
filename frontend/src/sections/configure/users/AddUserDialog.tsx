import { createSignal, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextField } from '@/ui/elements/inputs/TextField';
import { PasswordField } from '@/ui/elements/inputs/PasswordField';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import type { SaveOutcome } from '../shared/saveOutcome';
import { InsertCentralUser } from './users.generated';
import {
  canSaveNewUser,
  insertInput,
  insertUserOutcome,
  newUserDraft,
  passwordsDiffer,
  type NewUserDraft,
  type UserField,
} from './userEditor';

/*
 * Add a user (#3326): a username, their name and email, and a password typed
 * twice. Saved when the user confirms; the new user's page opens next, where
 * they are given stores and permissions. A rule the server names shows its
 * message beside the field it concerns.
 */
export const AddUserDialog = (props: {
  storeId: string;
  onClose: () => void;
  /** The new user's id, to open their page. */
  onSaved: (id: string) => void;
}) => {
  const [draft, setDraft] = createSignal<NewUserDraft>(
    untrack(() => newUserDraft(generateUUID()))
  );
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: UserField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: UserField | 'form') =>
    error()?.field === field ? error()?.message : undefined;
  const update = (patch: Partial<NewUserDraft>) => {
    setDraft({ ...draft(), ...patch });
    const field = error()?.field;
    if (field && field !== 'form' && field in patch) setError(undefined);
  };

  const show = (outcome: SaveOutcome<UserField>) => {
    switch (outcome.kind) {
      case 'saved':
        props.onSaved(draft().id);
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

  const save = async () => {
    if (saving() || !canSaveNewUser(draft())) return;
    setSaving(true);
    setError(undefined);
    const outcome = insertUserOutcome(
      await graphqlFetch(InsertCentralUser, {
        storeId: props.storeId,
        input: insertInput(draft()),
      })
    );
    setSaving(false);
    show(outcome);
  };

  return (
    <RecordEditDialog
      title={t('configure.users.add')}
      testId="user-add-modal"
      saving={saving()}
      canSave={canSaveNewUser(draft())}
      error={errorOn('form')}
      errorTestId="user-add-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('configure.users.username')} required>
        <TextField
          label={t('configure.users.username')}
          hideLabel
          required
          width="full"
          autocomplete="off"
          data-testid="user-add-username-input"
          errorTestId="user-add-username-error"
          disabled={saving()}
          value={draft().username}
          error={errorOn('username')}
          onInput={e => update({ username: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.first-name')}>
        <TextField
          label={t('label.first-name')}
          hideLabel
          width="full"
          data-testid="user-add-first-name-input"
          disabled={saving()}
          value={draft().firstName}
          onInput={e => update({ firstName: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.last-name')}>
        <TextField
          label={t('label.last-name')}
          hideLabel
          width="full"
          data-testid="user-add-last-name-input"
          disabled={saving()}
          value={draft().lastName}
          onInput={e => update({ lastName: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.email')}>
        <TextField
          label={t('label.email')}
          hideLabel
          width="full"
          type="email"
          data-testid="user-add-email-input"
          disabled={saving()}
          value={draft().email}
          onInput={e => update({ email: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('configure.users.password')} required>
        <PasswordField
          label={t('configure.users.password')}
          hideLabel
          required
          width="full"
          autocomplete="new-password"
          data-testid="user-add-password-input"
          errorTestId="user-add-password-error"
          disabled={saving()}
          value={draft().password}
          error={errorOn('password')}
          onInput={e => update({ password: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('configure.users.confirm-password')} required>
        <PasswordField
          label={t('configure.users.confirm-password')}
          hideLabel
          required
          width="full"
          autocomplete="new-password"
          data-testid="user-add-confirm-password-input"
          errorTestId="user-add-confirm-password-error"
          disabled={saving()}
          value={draft().confirmPassword}
          error={
            passwordsDiffer(draft())
              ? t('configure.users.error.passwords-differ')
              : undefined
          }
          onInput={e => update({ confirmPassword: e.currentTarget.value })}
        />
      </FieldRow>
    </RecordEditDialog>
  );
};
