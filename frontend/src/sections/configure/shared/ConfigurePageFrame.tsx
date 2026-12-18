import { Show, type JSX } from 'solid-js';
import { t } from '@/intl';
import { Page } from '@/ui/layout/Page/Page';
import { Header } from '@/ui/layout/Header/Header';
import { Breadcrumb } from '@/ui/layout/Header/Breadcrumb';
import { HeaderButtons } from '@/ui/layout/Header/HeaderButtons';
import { CentralIcon } from '@/ui/icons';
import styles from './ConfigurePageFrame.module.css';

/*
 * The frame of a Configure page built for Configure (#3326): the app bar with
 * the page's name (the breadcrumb's leaf is the page's <h1>, so the body adds
 * no second title) and its actions, then the scope line — who a change here
 * reaches — above the page's own content.
 *
 * Screens that moved in from Manage keep their own Page frame; this is for the
 * new pages (Units and the lists after it) and the old Settings sections.
 */
export interface ConfigurePageFrameProps {
  /** The page's name, already translated. */
  title: string;
  /** Who a change here reaches, already translated ("Every store"). */
  scope?: string;
  /** The page's actions, at the end of the app bar (Add unit). */
  actions?: JSX.Element;
  /** The body is one table that fills it and scrolls itself. */
  fillBody?: boolean;
  children: JSX.Element;
}

export const ConfigurePageFrame = (props: ConfigurePageFrameProps) => (
  <Page
    fillBody={props.fillBody}
    header={
      <Header>
        <Breadcrumb
          crumbs={[{ label: t('configure') }, { label: props.title }]}
        />
        <Show when={props.actions}>
          <HeaderButtons>{props.actions}</HeaderButtons>
        </Show>
      </Header>
    }
  >
    <div
      class={styles.frame}
      data-fill={props.fillBody ? '' : undefined}
      data-testid="configure-page"
    >
      <Show when={props.scope}>
        <p class={styles.scope} data-testid="configure-scope">
          <CentralIcon aria-hidden="true" />
          {props.scope}
        </p>
      </Show>
      {props.children}
    </div>
  </Page>
);
