import {
  batch,
  createEffect,
  createSignal,
  For,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js';
import type { Component, JSX } from 'solid-js';
import { changeLanguage, isRtl, locale, t } from '../intl';
import { createDocumentTitle } from '../documentTitle';
import { generateUUID } from '../uuid';
import { Alert } from '../ui/elements/feedback/Alert';
import { Spinner } from '../ui/elements/feedback/Spinner';
import { Button } from '../ui/elements/buttons/Button';
import { IconButton } from '../ui/elements/buttons/IconButton';
import { TextField } from '../ui/elements/inputs/TextField';
import { HomeIcon, RefreshIcon, TransferHorizontalIcon } from '../ui/icons';
import { AppLogo } from '../ui/branding/AppLogo';
import { LanguageSelector } from '../ui/layout/AppShell/LanguageSelector';
import type { DiscoveryHostApi, HostInfo } from './hostContract';
import { handoffPath } from './discoveryReturn';
import {
  autoconnectTarget,
  connectToServer,
  DISCOVERY_POLL_MS,
  DISCOVERY_TIMEOUT_MS,
  discoveryReturnAddress,
  effectiveFlags,
  frontEndHostDisplay,
  mergeServers,
  parseDiscoveryFlags,
  parseManualServer,
  readInstallMode,
  readPreviousServer,
  recordInstallMode,
  serverKey,
  shouldAskInstallMode,
  STANDALONE_LOCAL_SERVER,
  standaloneSeededFailure,
  toFrontEndHost,
  withLocality,
  type DiscoveryFlags,
  type FrontEndHost,
  type InstallMode,
} from './discovery';
import layout from '../ui/styles/LoginInitLayout.module.css';
import styles from './Discovery.module.css';

/*
 * Server discovery (spec/desktop § server discovery / § server selection) —
 * the shells' bundled pre-server screen: list the servers announcing on the
 * LAN, let the user choose one or enter one directly, auto-connect a
 * returning user, and never leave the page on a failed choice. Composed from
 * the shared boot-screen shell (LoginInitLayout — the same hero + panel as
 * Login/Initialisation, since this screen precedes both).
 *
 * The page is CONSTRUCTED against a host (./hostContract.ts, resolved once in
 * entry.tsx): the shell supplies facts and native capabilities, this
 * component owns every decision — the list's accumulation and locality
 * marking, the bounded not-found outcome, what is remembered, and the probe →
 * record → navigate ordering of a connection (discovery.ts). A page-load
 * without a host (a plain browser tab) renders NoHostPage instead; there is
 * deliberately no `if (no host)` anywhere below.
 */

// The shared boot-screen frame every outcome of this page renders in — also
// the single owner of document direction/lang in THIS document (the page is
// its own html entry, so App.tsx's owner never runs here): driven by the real
// i18n locale (RTL for ar/prs/ps), flipped live by the footer
// LanguageSelector.
const DiscoveryFrame: Component<{
  children: JSX.Element;
  /** A low-key action beside the language selector, in the same row the
   * login and initialisation screens put "change server" in. */
  secondaryAction?: JSX.Element;
}> = props => {
  // The tab names this screen too — the shell's window title while no server
  // is chosen.
  createDocumentTitle(() => 'discovery.heading');
  createEffect(() => {
    document.documentElement.dir = isRtl() ? 'rtl' : 'ltr';
    document.documentElement.lang = locale();
  });

  return (
    /* data-compact-at: this page's panel needs the full width sooner than a phone
       breakpoint gives it — the server list, its refresh control and the URL
       field with a button beside it are cramped in half a tablet's portrait
       width (LoginInitLayout § opt-in). */
    <div class={layout.page} data-compact-at="tablet">
      <section class={layout.hero} aria-label={t('discovery.heading')}>
        <h1 class={layout.heroHeading}>
          {t('discovery.heading')} {t('discovery.sub-heading')}
        </h1>
        <p class={layout.heroBody}>{t('discovery.body')}</p>
      </section>

      <main class={layout.panel}>
        <div class={layout.formArea}>
          <div class={styles.column}>
            <AppLogo class={layout.logo} />

            {props.children}

            <div class={layout.formActions}>
              {props.secondaryAction}
              <div class={layout.languageAction}>
                <LanguageSelector
                  language={locale()}
                  onSelect={v => void changeLanguage(v)}
                />
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

/** Opened outside any shell (a plain browser tab): nothing here can browse
 * the network. Stated rather than left as an eternal empty search. */
export const NoHostPage: Component = () => (
  <DiscoveryFrame>
    <Alert severity="warning" testId="discovery-no-host">
      {t('discovery.no-host')}
    </Alert>
  </DiscoveryFrame>
);

export const DiscoveryPage: Component<{ host: DiscoveryHostApi }> = props => {
  // Read once: both are fixed for this page-load — the shell sets the flags
  // at navigation, and the remembered server only changes by leaving this
  // page (a successful connection navigates away).
  const flags = parseDiscoveryFlags(window.location.search);
  const previous = readPreviousServer();
  // The stored answer to "what is this device for" (discovery.ts § install
  // mode). A signal, not a read-once, because choosing rewrites the screen.
  const [mode, setMode] = createSignal(readInstallMode());
  // Whether the role was answered HERE, on this page-load, rather than read
  // back from storage. Neither the stored role nor the launch flags change
  // when the user answers, so without this the re-ask case cannot be answered
  // at all (discovery.ts § shouldAskInstallMode / § effectiveFlags).
  const [answered, setAnswered] = createSignal(false);
  // Asked for from the list, rather than by the rules below. A stored role is
  // a CHOICE and has to stay changeable: client mode is never re-asked
  // automatically (returning to the list is the common path and an extra step
  // every time would be wrong), which left clearing app data as the only way
  // back to the question.
  const [reopen, setReopen] = createSignal(false);

  // This machine serves everyone iff the install was built that way
  // (standalone=true, OMS-REG-DESK-01.32) OR its user said so. The launch flag
  // wins: a standalone install is never offered a choice, whatever is stored.
  // One flag set, downstream (discovery.ts § effectiveFlags).
  const effective = (): DiscoveryFlags =>
    effectiveFlags(flags, mode(), answered());
  const servesItself = () => effective().standalone;

  // Whether to ask the role (discovery.ts § shouldAskInstallMode), or the
  // user asked for it back.
  const undecided = () =>
    reopen() || shouldAskInstallMode(flags, mode(), answered());

  // Whether the question is this install's to answer at all: a desktop client
  // was never offered it, and a standalone install must never be
  // (OMS-REG-DESK-01.32). The same conditions shouldAskInstallMode gates on.
  const roleIsChoosable = flags.canHostServer && !flags.standalone;

  // Where the landing screen can send the user back to (OMS-REG-DESK-01.21):
  // this page, told not to bounce straight back and told the install's mode, so
  // a standalone return is never offered the chooser (OMS-REG-DESK-01.32).
  // Passed on every hand-off via the connect path (./discoveryReturn.ts).
  // Built from the LAUNCH flags, not the effective ones: standalone=true must
  // mean "this install carries its own server", so a stored role does not
  // disguise itself as one on the way back — that is what lets the return
  // offer the chooser above.
  const returnUrl = () => discoveryReturnAddress(window.location, flags);

  const choose = (chosen: InstallMode) => {
    recordInstallMode(chosen);
    batch(() => {
      setMode(chosen);
      setAnswered(true);
      setReopen(false);
    });
  };

  return (
    <DiscoveryFrame
      secondaryAction={
        <Show when={roleIsChoosable && !undecided()}>
          <button
            type="button"
            class={layout.secondaryAction}
            onClick={() => setReopen(true)}
            data-testid="discovery-change-mode"
          >
            <TransferHorizontalIcon class={layout.secondaryActionIcon} />
            {t('discovery.change-mode')}
          </button>
        </Show>
      }
    >
      <Switch>
        {/* Asked once, on a machine that could serve or be served. */}
        <Match when={undecided()}>
          <ModeChooser onChoose={choose} />
        </Match>
        {/* This machine's own server, used without asking (OMS-REG-DESK-01.32). */}
        <Match when={servesItself()}>
          <StandaloneConnect
            host={props.host}
            flags={effective()}
            returnUrl={returnUrl()}
          />
        </Match>
        {/* A client install: the list. */}
        <Match when={true}>
          <ServerChooser
            host={props.host}
            flags={flags}
            previous={previous}
            returnUrl={returnUrl()}
          />
        </Match>
      </Switch>
    </DiscoveryFrame>
  );
};

/** The one-time question a machine that could be either has to answer
 * (spec/android § deployment modes: "the role is a deployment fact, not a
 * build", so the same installed app must be able to be either). Kept on this
 * page rather than given a screen of its own: it is the same pre-server
 * moment, in the same frame, and the answer decides which arm of this page
 * renders next. Remembered, so it is asked once. */
const ModeChooser: Component<{
  onChoose: (mode: InstallMode) => void;
}> = props => (
  <section class={styles.outcome} aria-labelledby="discovery-mode-heading">
    <h2 id="discovery-mode-heading" class={styles.sectionHeading}>
      {t('discovery.mode-heading')}
    </h2>
    <div class={styles.modeChoices}>
      <Button
        variant="secondary"
        onClick={() => props.onChoose('server')}
        data-testid="discovery-mode-server"
      >
        {t('discovery.mode-server')}
      </Button>
      <Button
        variant="secondary"
        onClick={() => props.onChoose('client')}
        data-testid="discovery-mode-client"
      >
        {t('discovery.mode-client')}
      </Button>
    </div>
  </section>
);

// The landing path of every successful connection: login, carrying the way
// back here (OMS-REG-DESK-01.21) and the language active at click time (chosen
// on this page, unreachable across origins otherwise —
// OMS-REG-DESK-01.22/.23/24). One place, so chosen, entered, remembered and
// standalone servers all get it.
const landingPath = (returnUrl: string) => handoffPath(returnUrl, locale());

/** A standalone install: its own server answers, or the failure is stated
 * with a retry — never a chooser (OMS-REG-DESK-01.32, spec § standalone
 * auto-connection). */
const StandaloneConnect: Component<{
  host: DiscoveryHostApi;
  flags: DiscoveryFlags;
  returnUrl: string;
}> = props => {
  // Not connected to the install's own server. Seeded when the launch flags
  // mean no attempt will be made (the user chose to come back, or the shell's
  // own launch check already elapsed): the state is stated with its retry
  // rather than left as a "connecting" spinner nothing is driving
  // (OMS-REG-DESK-01.13's bounded-wait principle).
  const [failed, setFailed] = createSignal(
    standaloneSeededFailure(props.flags)
  );

  // Cleanup must make in-flight work INERT, not merely stop it: an attempt
  // resolving after unmount must not write signals. Checked after every await.
  let disposed = false;
  onCleanup(() => (disposed = true));

  const attempt = async () => {
    setFailed(false);
    // A standalone install always reconnects to its own server, so there is
    // nothing to remember (OMS-REG-DESK-01.32/21).
    const connected = await connectToServer(
      props.host,
      STANDALONE_LOCAL_SERVER,
      { path: landingPath(props.returnUrl), remember: false }
    );
    if (disposed || connected) return;
    setFailed(true);
  };

  onMount(() => {
    // The install's own server is used without asking (OMS-REG-DESK-01.32) —
    // but never after the shell's launch check failed or the user chose to come
    // back (OMS-REG-DESK-01.2/.3, OMS-REG-DESK-01.21).
    if (autoconnectTarget(props.flags, undefined)) void attempt();
  });

  return (
    <Switch>
      <Match when={failed()}>
        <div class={styles.outcome}>
          <Alert severity="error" testId="discovery-standalone-error">
            {t('discovery.standalone-unreachable')}
          </Alert>
          <Button
            variant="secondary"
            onClick={() => void attempt()}
            data-testid="discovery-standalone-retry"
          >
            {t('button.retry')}
          </Button>
        </div>
      </Match>
      <Match when={true}>
        <div class={styles.searching} role="status">
          <Spinner
            sizeRem={1.25}
            label={t('discovery.connecting-standalone')}
          />
          <span aria-hidden="true">{t('discovery.connecting-standalone')}</span>
        </div>
      </Match>
    </Switch>
  );
};

/** A client install: the announced-server list, manual entry, and the
 * auto-connection to a remembered server. */
const ServerChooser: Component<{
  host: DiscoveryHostApi;
  flags: DiscoveryFlags;
  previous: FrontEndHost | undefined;
  returnUrl: string;
}> = props => {
  const [servers, setServers] = createSignal<FrontEndHost[]>([]);
  // The bounded wait elapsed with nothing found (OMS-REG-DESK-01.13).
  const [notFound, setNotFound] = createSignal(false);
  // Key of the server a connection attempt is in flight for ('manual' for the
  // entered URL) — one attempt at a time, and the row shows it.
  const [connecting, setConnecting] = createSignal<string>();
  // Display address of the server a choice (or the launch check) failed for —
  // the "could not be connected to" notice (OMS-REG-DESK-01.2/.3,
  // OMS-REG-DESK-01.16). Seeded from ?timedout: the shell's own launch check
  // already failed on the remembered server before it showed this page.
  const [failedServer, setFailedServer] = createSignal<string | undefined>(
    props.flags.timedout && props.previous
      ? frontEndHostDisplay(props.previous)
      : undefined
  );
  const [manualUrl, setManualUrl] = createSignal(
    props.previous ? frontEndHostDisplay(props.previous) : 'https://'
  );
  const [manualError, setManualError] = createSignal<string>();
  // An auto-connection from launch is in flight, so nothing of the chooser is
  // on screen yet (OMS-REG-DESK-01.1). False from the start when there is
  // nothing to attempt — a first launch, or a return that must not reconnect.
  const [launchAttempt, setLaunchAttempt] = createSignal(
    autoconnectTarget(props.flags, props.previous) !== undefined
  );

  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
  // Cleanup must make the in-flight work INERT, not merely cancel timers: a
  // poll or connection attempt resolving after unmount must not write signals
  // or storage. Checked after every await.
  let disposed = false;
  const stopTimers = () => {
    if (pollTimer != null) clearInterval(pollTimer);
    if (timeoutTimer != null) clearTimeout(timeoutTimer);
    pollTimer = timeoutTimer = undefined;
  };
  onCleanup(() => {
    disposed = true;
    stopTimers();
  });

  // This machine's facts, re-read per search (the network can change while
  // the page is open) — every poll of that search computes locality and
  // display addresses against them (discovery.ts § toFrontEndHost).
  let hostInfo: HostInfo | undefined;

  const poll = async () => {
    const result = await props.host.announcements().catch(() => undefined);
    if (disposed || !result || !hostInfo) return;
    const info = hostInfo;
    setServers(current =>
      mergeServers(
        current,
        result.announcements.map(a => toFrontEndHost(a, info))
      )
    );
    // Finding anything at all cancels the not-found outcome
    // (OMS-REG-DESK-01.14).
    if (servers().length > 0) {
      if (timeoutTimer != null) clearTimeout(timeoutTimer);
      timeoutTimer = undefined;
      setNotFound(false);
    }
  };

  // Start (or restart) the search. Searching again starts clean
  // (OMS-REG-DESK-01.15): a server that has gone away does not persist in the
  // list.
  const search = async () => {
    stopTimers();
    batch(() => {
      setServers([]);
      setNotFound(false);
    });
    hostInfo = await props.host.hostInfo().catch(() => hostInfo);
    if (disposed) return;
    props.host.startDiscovery();
    pollTimer = setInterval(() => void poll(), DISCOVERY_POLL_MS);
    timeoutTimer = setTimeout(() => {
      void (async () => {
        // One last read before deciding. The interval's final tick is up to
        // DISCOVERY_POLL_MS before this moment, so a server that announced
        // in between is sitting in the host's list unpolled — reaching the
        // not-found outcome with it there is exactly what OMS-REG-DESK-01.14
        // forbids.
        await poll();
        if (disposed) return;
        // An empty list now means the wait genuinely elapsed with nothing
        // (OMS-REG-DESK-01.13). Stop polling — the outcome offers "search
        // again" rather than silently continuing.
        if (servers().length === 0) {
          stopTimers();
          setNotFound(true);
        }
      })();
    }, DISCOVERY_TIMEOUT_MS);
  };

  // One connection attempt (its ordering in discovery.ts § connectToServer:
  // probe, record, navigate). Failure leaves the user HERE, list intact, told
  // which server could not be connected to (OMS-REG-DESK-01.16).
  const connect = async (server: FrontEndHost, key: string) => {
    if (connecting() !== undefined) return;
    batch(() => {
      setConnecting(key);
      setFailedServer(undefined);
    });
    const connected = await connectToServer(props.host, server, {
      path: landingPath(props.returnUrl),
      remember: true,
    });
    // Connected: the window is navigating away — leave the row's spinner on.
    if (disposed || connected) return connected;
    batch(() => {
      setConnecting(undefined);
      setFailedServer(frontEndHostDisplay(server));
    });
    return connected;
  };

  const chooseServer = (server: FrontEndHost) =>
    void connect(server, serverKey(server));

  // The auto-connection to a remembered server (OMS-REG-DESK-01.1). Its
  // locality is re-decided against this machine first (discovery.ts §
  // withLocality): a listed server's is computed fresh every poll, but a
  // remembered — or adopted — record's is as old as the record, and it is what
  // tells the host how to answer that server's certificate error. This
  // machine's facts are asked for here rather than waited on from the search
  // beneath, so the two stay independent.
  const autoconnect = async (target: FrontEndHost): Promise<boolean> => {
    const info = await props.host.hostInfo().catch(() => undefined);
    if (disposed) return false;
    return (
      (await connect(
        info ? withLocality(target, info) : target,
        serverKey(target)
      )) ?? false
    );
  };

  const submitManual = (event: SubmitEvent) => {
    event.preventDefault();
    const server = parseManualServer(manualUrl(), generateUUID().toUpperCase());
    if (!server) {
      setManualError(t('error.invalid-url'));
      return;
    }
    setManualError(undefined);
    void connect(server, 'manual');
  };

  onMount(() => {
    // A remembered server is used without asking (OMS-REG-DESK-01.1); the
    // search still runs beneath the attempt so a failure lands on a ready list.
    // Never after the shell's launch check failed or the user chose to come
    // back (OMS-REG-DESK-01.2/.3, OMS-REG-DESK-01.21).
    const target = autoconnectTarget(props.flags, props.previous);
    if (target) {
      // ...and while that attempt is in flight the chooser is NOT drawn.
      // OMS-REG-DESK-01.1 is "the discovery screen is never shown", so painting
      // the list and then navigating away flashed a screen the returning user
      // was never meant to see.
      //
      // Dropped only when the attempt FAILS, which is exactly when the
      // chooser becomes the right thing to show. On success the window is
      // already navigating away, and clearing it there put the chooser back
      // on screen for the duration of the teardown — the same flash, moved.
      void autoconnect(target).then(connected => {
        if (!connected) setLaunchAttempt(false);
      });
    }
    void search();
  });

  return (
    <Show
      when={!launchAttempt()}
      fallback={
        /* A returning user is not shown the chooser at all while their
           remembered server is being reached (OMS-REG-DESK-01.1) — only that something
           is happening. */
        <div class={styles.searching} role="status">
          <Spinner sizeRem={1.25} label={t('discovery.connecting')} />
          <span aria-hidden="true">{t('discovery.connecting')}</span>
        </div>
      }
    >
      <Show when={failedServer()}>
        {/* Told which server could not be connected to, still on the list
            (OMS-REG-DESK-01.2/.3, OMS-REG-DESK-01.16). role=alert announces it when a choice fails
            live. */}
        <Alert severity="error" testId="discovery-connect-error">
          {t('error.unable-to-connect', { server: failedServer()! })}
        </Alert>
      </Show>

      <section aria-labelledby="discovery-servers-heading">
        <div class={styles.sectionHead}>
          <h2 id="discovery-servers-heading" class={styles.sectionHeading}>
            {t('discovery.select-server')}
          </h2>
          <IconButton
            icon={<RefreshIcon />}
            label={t('discovery.search-again')}
            size="small"
            onClick={() => void search()}
            data-testid="discovery-refresh"
          />
        </div>

        <Switch>
          <Match when={notFound()}>
            {/* The bounded wait elapsed: a stated outcome with a way to
                search again, not an unbounded spinner (OMS-REG-DESK-01.13). */}
            <div class={styles.outcome}>
              <Alert severity="warning" testId="discovery-not-found">
                {t('error.server-not-found')}
              </Alert>
              <Button
                variant="secondary"
                icon={<RefreshIcon />}
                onClick={() => void search()}
                data-testid="discovery-search-again"
              >
                {t('discovery.search-again')}
              </Button>
            </div>
          </Match>
          <Match when={servers().length === 0}>
            <div class={styles.searching} role="status">
              <Spinner sizeRem={1.25} label={t('searching')} />
              <span aria-hidden="true">{t('searching')}</span>
            </div>
          </Match>
          <Match when={true}>
            <ul
              class={styles.serverList}
              data-scroll-rail=""
              data-testid="discovery-server-list"
            >
              <For each={servers()}>
                {server => (
                  <li>
                    <button
                      type="button"
                      class={styles.serverRow}
                      disabled={connecting() !== undefined}
                      onClick={() => chooseServer(server)}
                      data-testid="discovery-server"
                      data-server-key={serverKey(server)}
                    >
                      <span class={styles.serverAddress}>
                        {frontEndHostDisplay(server)}
                      </span>
                      <Show when={server.isLocal}>
                        {/* Marked as this machine's own server (OMS-REG-DESK-01.6/.7) —
                            icon + text, not icon alone. */}
                        <span class={styles.thisMachine}>
                          <HomeIcon />
                          {t('discovery.this-machine')}
                        </span>
                      </Show>
                      <Show when={connecting() === serverKey(server)}>
                        <Spinner
                          sizeRem={1}
                          label={t('discovery.connecting')}
                        />
                      </Show>
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Match>
        </Switch>
      </section>

      <form onSubmit={submitManual}>
        <div class={styles.manualRow}>
          <div class={styles.manualField}>
            <TextField
              label={t('discovery.manual-url')}
              /* Matched to the Connect button beside it: a secondary Button is
                 --button-height (36px) and a standard field --input-height
                 (40px), so the button read as undersized next to the URL it
                 belongs to. Both scales agree at small — 36px, and 44px once
                 (pointer: coarse) applies, which clears WCAG 2.5.5 AAA on the
                 tablets where this was noticed. */
              size="small"
              type="text"
              name="server-url"
              autocomplete="off"
              value={manualUrl()}
              onInput={e => setManualUrl(e.currentTarget.value)}
              error={manualError()}
              errorTestId="discovery-manual-url-error"
              data-testid="discovery-manual-url-input"
            />
          </div>
          <Button
            type="submit"
            variant="secondary"
            class={styles.manualConnect}
            loading={connecting() === 'manual'}
            data-testid="discovery-manual-connect"
          >
            {t('button.connect')}
          </Button>
        </div>
      </form>
    </Show>
  );
};
