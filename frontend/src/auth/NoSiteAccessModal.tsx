import { Show, type Component } from 'solid-js';
import { logout, noSiteAccess } from './authContext';
import { t } from '../intl';
import { Dialog } from '../ui/elements/feedback/Dialog';
import { Button } from '../ui/elements/buttons/Button';
import { LockIcon } from '../ui/icons';

// Spec (Store login, SL-7): the user's last store on this site was removed.
// Nothing here can be used any more, so the single OK ends the session and the
// login page follows.
export const NoSiteAccessModal: Component = () => (
  <Show when={noSiteAccess()}>
    <Dialog
      open
      dismissable={false}
      onClose={() => {}}
      testId="no-site-access-modal"
      title={t('auth.no-site-access-title')}
      icon={<LockIcon />}
      description={t('auth.no-site-access-message')}
      actions={
        <Button
          variant="secondary"
          confirms="plain"
          data-testid="no-site-access-ok"
          onClick={() => void logout()}
        >
          {t('button.ok')}
        </Button>
      }
    />
  </Show>
);
