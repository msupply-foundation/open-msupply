import { createSignal } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { Alert } from '@/ui/elements/feedback/Alert';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { PasswordField } from '@/ui/elements/inputs/PasswordField';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import { SetCentralUserPassword } from './users.generated';
import {
  canSavePassword,
  passwordsDiffer,
  setPasswordOutcome,
  type PasswordPair,
} from './userEditor';

/*
 * Reset password (#3326): the admin types a new password twice and it is set
 * at once. The server has no emailed reset link, so the admin passes the
 * password on. Setting it signs the user out everywhere (the server ends
 * their sessions), which the dialog says before Save.
 */
export const ResetPasswordDialog = (props: {
  storeId: string;
  userId: string;
  /** Who it is for, as the page names them. */
  name: string;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const [pair, setPair] = createSignal<PasswordPair>({
    password: '',
    confirmPassword: '',
  });
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: 'password' | 'form'; message: string } | undefined
  >();

  const save = async () => {
    if (saving() || !canSavePassword(pair())) return;
    setSaving(true);
    setError(undefined);
    const outcome = setPasswordOutcome(
      await graphqlFetch(SetCentralUserPassword, {
        storeId: props.storeId,
        input: { id: props.userId, password: pair().password },
      })
    );
    setSaving(false);
    switch (outcome.kind) {
      case 'saved':
        props.onSaved();
        return;
      case 'rejected':
        setError({
          // A username rule cannot come from setting a password.
          field: outcome.field === 'password' ? 'password' : 'form',
          message: t(outcome.messageKey),
        });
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

  return (
    <RecordEditDialog
      title={t('configure.users.reset-password')}
      testId="user-reset-password-modal"
      saving={saving()}
      canSave={canSavePassword(pair())}
      error={error()?.field === 'form' ? error()?.message : undefined}
      errorTestId="user-reset-password-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <Alert severity="info">
        {t('configure.users.reset-password-signs-out', { name: props.name })}
      </Alert>
      <FieldRow label={t('configure.users.new-password')} required>
        <PasswordField
          label={t('configure.users.new-password')}
          hideLabel
          required
          width="full"
          autocomplete="new-password"
          data-testid="user-new-password-input"
          errorTestId="user-new-password-error"
          disabled={saving()}
          value={pair().password}
          error={error()?.field === 'password' ? error()?.message : undefined}
          onInput={e => {
            setPair({ ...pair(), password: e.currentTarget.value });
            if (error()?.field === 'password') setError(undefined);
          }}
        />
      </FieldRow>
      <FieldRow label={t('configure.users.confirm-password')} required>
        <PasswordField
          label={t('configure.users.confirm-password')}
          hideLabel
          required
          width="full"
          autocomplete="new-password"
          data-testid="user-confirm-new-password-input"
          errorTestId="user-confirm-new-password-error"
          disabled={saving()}
          value={pair().confirmPassword}
          error={
            passwordsDiffer(pair())
              ? t('configure.users.error.passwords-differ')
              : undefined
          }
          onInput={e =>
            setPair({ ...pair(), confirmPassword: e.currentTarget.value })
          }
        />
      </FieldRow>
    </RecordEditDialog>
  );
};
