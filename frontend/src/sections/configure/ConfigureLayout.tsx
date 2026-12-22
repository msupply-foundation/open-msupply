import { createMemo, createSignal, For, Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import type { Component } from 'solid-js';
import {
  A,
  Navigate,
  useLocation,
  useParams,
  type RouteSectionProps,
} from '@solidjs/router';
import { t } from '@/intl';
import { SearchField } from '@/ui/elements/inputs/SearchField';
import { EmptyState } from '@/ui/elements/feedback/EmptyState';
import { ChevronLeftIcon } from '@/ui/icons';
import {
  useFullScreen,
  useShellOverlay,
} from '@/ui/layout/AppShell/shellContext';
import { appReturnPath } from '@/nav/appReturnPath';
import { storePath, storeRelativePath } from '@/nav/storeRelativePath';
import {
  GROUP_LABEL_KEYS,
  offeredGroups,
  pageAccess,
  pageForPath,
} from './configurePages';
import { CONFIGURE_PAGE_ICONS } from './configureIcons';
import { storeQuery } from './store-pages/storeQuery';
import styles from './Configure.module.css';

/*
 * The Configure area's frame (#3326): the index of the pages this user is
 * offered down the inline-start side, the routed page beside it. Every list
 * it shows comes from the registry (configurePages.ts).
 *
 * Configure takes the whole page: while it is open the shell draws neither
 * the app's menu nor the bottom bar (nav/ShellLayout), so the index stands
 * where the menu was — one sidebar, not two side by side — and its first
 * link, "Back to app", is the way out.
 *
 * The router's own gates (nav/navGates) see Configure as one destination open
 * to everyone, so each PAGE is guarded here, with the router's verdicts: a
 * page whose capability gate fails is not there at all — its URL goes to the
 * first page offered — and a page only the permission withholds shows the
 * no-permission notice with its URL kept.
 */
const ConfigureLayout: Component<RouteSectionProps> = props => {
  const params = useParams<{ storeId: string }>();
  const location = useLocation();
  const relativePath = () =>
    storeRelativePath(location.pathname, params.storeId);
  const page = () => pageForPath(relativePath());
  // A string, so a re-evaluation that reaches the same verdict changes
  // nothing below it.
  const access = createMemo(() => {
    const current = page();
    return current ? pageAccess(current).kind : 'ok';
  });

  // A table's full-screen toggle hides the app's menu; here the index is the
  // menu, so it gives way too.
  const fullScreen = useFullScreen();
  const indexShown = () => !fullScreen?.isFullScreen();

  return (
    <div class={styles.layout} data-index={indexShown() ? '' : undefined}>
      <Show when={indexShown()}>
        <ConfigureIndex storeId={params.storeId} currentSlug={page()?.slug} />
      </Show>
      <div class={styles.main}>
        <Show
          when={access() === 'ok'}
          fallback={
            <Show
              when={access() === 'denied'}
              fallback={
                <Navigate href={storePath(params.storeId, 'configure')} />
              }
            >
              <EmptyState
                title={t('heading.cannot-do-that')}
                message={t('messages.no-permission-for-screen')}
                data-testid="no-permission-screen"
              />
            </Show>
          }
        >
          {props.children}
        </Show>
      </div>
    </div>
  );
};

/**
 * The index: "Back to app" (to the screen Configure was opened from,
 * nav/appReturnPath), a search box and the area's name, then each group's
 * heading and its pages as links (real links, so a page opens in a new tab),
 * each with its own picture (configureIcons.ts; decorative, the name beside
 * it is the link's name). The search narrows the links by their (translated)
 * names; it searches page names only, not the settings on them. A Store
 * page's link keeps the store the Store pages are on (`?store=`).
 */
const ConfigureIndex: Component<{
  storeId: string;
  currentSlug: string | undefined;
}> = props => {
  const [query, setQuery] = createSignal('');
  // The store the Store pages are showing (`?store=`), carried from one to
  // the next so the whole group stays on it.
  const location = useLocation();
  const storeParam = () =>
    new URLSearchParams(location.search).get('store') ?? undefined;
  // Inert while a page's slide-over panel covers the viewport, as the menu
  // bar this stands in for is (KB-X2).
  const shellOverlay = useShellOverlay();
  const groups = createMemo(() => {
    const term = query().trim().toLocaleLowerCase();
    return offeredGroups()
      .map(entry => ({
        group: entry.group,
        pages: term
          ? entry.pages.filter(page =>
              t(page.labelKey).toLocaleLowerCase().includes(term)
            )
          : entry.pages,
      }))
      .filter(entry => entry.pages.length > 0);
  });

  return (
    <nav
      class={styles.index}
      aria-label={t('configure')}
      inert={shellOverlay?.panelOverlay()}
      data-testid="configure-index"
    >
      <A
        class={styles.back}
        href={appReturnPath(props.storeId)}
        data-testid="configure-back-to-app"
      >
        <ChevronLeftIcon />
        {t('button.back-to-app')}
      </A>
      <SearchField
        label={t('configure.search')}
        placeholder={t('configure.search')}
        value={query()}
        onSearch={setQuery}
        debounceMs={0}
        data-testid="configure-search"
      />
      <p class={styles.areaLabel}>{t('configure')}</p>
      <For
        each={groups()}
        fallback={
          <p class={styles.noMatch}>
            {t('configure.search-no-match', { query: query().trim() })}
          </p>
        }
      >
        {entry => (
          <div
            class={styles.group}
            data-testid={`configure-group-${entry.group}`}
          >
            <h2 class={styles.groupLabel}>
              {t(GROUP_LABEL_KEYS[entry.group])}
            </h2>
            <ul class={styles.links}>
              <For each={entry.pages}>
                {page => (
                  <li>
                    <A
                      class={styles.link}
                      href={`${storePath(props.storeId, `configure/${page.slug}`)}${
                        page.group === 'store' && page.slug !== 'store-records'
                          ? storeQuery(storeParam(), props.storeId)
                          : ''
                      }`}
                      aria-current={
                        props.currentSlug === page.slug ? 'page' : undefined
                      }
                      data-testid={`configure-link-${page.slug}`}
                    >
                      <Dynamic
                        component={CONFIGURE_PAGE_ICONS[page.slug]}
                        class={styles.linkIcon}
                      />
                      {t(page.labelKey)}
                    </A>
                  </li>
                )}
              </For>
            </ul>
          </div>
        )}
      </For>
    </nav>
  );
};

export default ConfigureLayout;
