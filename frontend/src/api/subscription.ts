// Trusted layer: our own GraphQL implementation. `as` assertions are permitted
// here (see kdd/type-safety).
//
// Minimal graphql-transport-ws client. Spec (Initialization Logic): we first
// try the subscription; any failure calls onFailure exactly once so the caller
// can fall back to polling.
import {
  isUnauthenticated,
  type GraphqlErrorItem,
  type TypedDocument,
} from './graphql';
import { reportUnauthenticated } from '../auth/authContext';
import {
  GRAPHQL_WS_PATH,
  SUBSCRIPTION_PING_INTERVAL_MS,
  SUBSCRIPTION_PONG_TIMEOUT_MS,
} from '../config';

type Handlers<TResult> = {
  onData: (data: TResult) => void;
  onFailure: () => void;
  /**
   * The server acknowledged the connection and the subscribe frame was sent —
   * the live channel is up. Fires before any data: a quiet subscription may
   * deliver nothing for a long time (the server pushes on change), so callers
   * must not treat "no data yet" as "not connected".
   */
  onEstablished?: () => void;
};

export function subscribe<TResult, TVariables>(
  document: TypedDocument<TResult, TVariables>,
  variables: TVariables | undefined,
  handlers: Handlers<TResult>
): () => void {
  let disposed = false;
  let failed = false;
  let ws: WebSocket;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let pongTimer: ReturnType<typeof setTimeout> | undefined;

  // Heartbeat (`window.document` — `document` here is the GraphQL one). The
  // server only pushes, so a socket whose far end has gone
  // without the close ever reaching us stays OPEN here for good — the
  // subscription would read as live while delivering nothing. Android does
  // exactly this to the embedded server's loopback socket while the device
  // dozes. Writing is what exposes it: the ping either fails at once (the peer
  // answers with a reset, so the socket closes) or goes unanswered, and either
  // way the channel is failed and the caller reconnects.
  const stopHeartbeat = () => {
    clearInterval(pingTimer);
    clearTimeout(pongTimer);
    pingTimer = undefined;
    pongTimer = undefined;
    window.document.removeEventListener('visibilitychange', onVisibilityChange);
  };
  const ping = () => {
    // One ping outstanding at a time; its timeout is the verdict.
    if (pongTimer != null) return;
    try {
      ws.send(JSON.stringify({ type: 'ping' }));
    } catch {
      return fail();
    }
    pongTimer = setTimeout(fail, SUBSCRIPTION_PONG_TIMEOUT_MS);
  };
  // Coming back to the app (screen on, app resumed) is when a dead socket is
  // most likely, and when the user is about to look at sync — check at once
  // rather than waiting for the next interval.
  function onVisibilityChange() {
    if (window.document.visibilityState === 'visible') ping();
  }
  const startHeartbeat = () => {
    pingTimer = setInterval(ping, SUBSCRIPTION_PING_INTERVAL_MS);
    window.document.addEventListener('visibilitychange', onVisibilityChange);
  };

  const fail = () => {
    stopHeartbeat();
    if (disposed || failed) return;
    failed = true;
    handlers.onFailure();
  };

  try {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(
      `${protocol}//${location.host}${GRAPHQL_WS_PATH}`,
      'graphql-transport-ws'
    );
  } catch {
    handlers.onFailure();
    return () => {};
  }

  ws.onopen = () =>
    ws.send(JSON.stringify({ type: 'connection_init', payload: {} }));
  ws.onerror = fail;
  ws.onclose = fail;
  ws.onmessage = event => {
    // A pong timeout fails the channel without closing the socket (that is the
    // caller's dispose), so frames can still land after it.
    if (failed || disposed) return;
    let message: {
      type?: string;
      payload?: { data?: unknown; errors?: GraphqlErrorItem[] };
    };
    try {
      message = JSON.parse(String(event.data)) as typeof message;
    } catch {
      return fail();
    }
    switch (message.type) {
      case 'connection_ack':
        ws.send(
          JSON.stringify({
            id: '1',
            type: 'subscribe',
            payload: { query: document.query, variables },
          })
        );
        startHeartbeat();
        handlers.onEstablished?.();
        break;
      case 'next':
        // Spec (Unexpected logout): a subscribe the server refuses arrives as
        // a `next` frame carrying the errors, then `complete`. An expired
        // session (after a server restart, say) raises the re-login modal
        // here, as a refused query does; nothing else would ask until the
        // next read, a minute away on an idle page.
        if (
          message.payload?.errors &&
          isUnauthenticated(message.payload.errors)
        )
          reportUnauthenticated();
        if (message.payload?.data != null)
          handlers.onData(message.payload.data as TResult);
        break;
      case 'ping':
        ws.send(JSON.stringify({ type: 'pong' }));
        break;
      case 'pong':
        clearTimeout(pongTimer);
        pongTimer = undefined;
        break;
      case 'error':
      case 'complete':
        fail();
        break;
    }
  };

  return () => {
    disposed = true;
    stopHeartbeat();
    try {
      ws.close();
    } catch {
      // already closed
    }
  };
}
