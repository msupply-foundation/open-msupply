import { lazy, Suspense } from 'solid-js';
import type { Component } from 'solid-js';
import { t } from '../intl';
import { Page } from '../ui/layout/Page/Page';
import { Header } from '../ui/layout/Header/Header';
import { Breadcrumb } from '../ui/layout/Header/Breadcrumb';
import { EmptyState } from '../ui/elements/feedback/EmptyState';
import { Button } from '../ui/elements/buttons/Button';
import { LinkButton } from '../ui/elements/buttons/LinkButton';

// The not-found page's illustration, which the React front end's error page
// also carried. Lazy as there, and suspending only its own boundary: the
// shell around this page is already drawn and must not be redrawn for it.
const UnhappyMan = lazy(() => import('../ui/icons/UnhappyMan'));

/*
 * What stands in for a screen that threw while being drawn, inside the shell
 * (#3543; spec/startup/rules.md § a screen that fails to draw). The menu and
 * the bottom bar are outside it, so the user can still go somewhere else,
 * switch store or log out. A real page like the not-found one (EntryPage): its
 * header is the only way into the menu at phone width.
 *
 * The wording is the error modal's for a failure it can't name, since this is
 * one: a fault in the app, with nothing for the user to fix.
 */
export const ScreenErrorPage: Component<{
  onRetry: () => void;
  /** Home, router-space. A link, like every destination (OMS-REG-NAV-02). */
  homeHref: string;
  /** Also called on following that link — for when Home is the failed screen,
   * where following it changes no address. */
  onHome?: () => void;
}> = props => (
  <Page
    header={
      <Header>
        <Breadcrumb crumbs={[{ label: t('error.something-wrong') }]} />
      </Header>
    }
  >
    <EmptyState
      title={t('error.something-wrong')}
      illustration={
        <Suspense>
          <UnhappyMan />
        </Suspense>
      }
      message={t('error.unmapped-body')}
      data-testid="screen-error"
    >
      <Button data-testid="screen-error-retry" onClick={() => props.onRetry()}>
        {t('button.try-again')}
      </Button>
      <LinkButton
        variant="ghost"
        href={props.homeHref}
        data-testid="screen-error-home"
        onClick={() => props.onHome?.()}
      >
        {t('error.go-to-home')}
      </LinkButton>
    </EmptyState>
  </Page>
);
