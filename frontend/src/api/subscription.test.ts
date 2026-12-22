import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribe } from './subscription';
import { reportUnauthenticated } from '../auth/authContext';
import type { TypedDocument } from './graphql';
import {
  SUBSCRIPTION_PING_INTERVAL_MS,
  SUBSCRIPTION_PONG_TIMEOUT_MS,
} from '../config';

vi.mock('../auth/authContext', () => ({ reportUnauthenticated: vi.fn() }));

// The heartbeat that exposes a half-open live channel: Android drops the
// embedded server's end of the loopback socket while the device dozes and the
// WebView never sees the close, so the socket reads OPEN while delivering
// nothing. Only a client write finds out.

class FakeSocket {
  static last: FakeSocket;
  sent: { type: string }[] = [];
  onopen?: () => void;
  onclose?: () => void;
  onerror?: () => void;
  onmessage?: (event: { data: string }) => void;
  closed = false;
  constructor() {
    FakeSocket.last = this;
  }
  send(data: string) {
    this.sent.push(JSON.parse(data) as { type: string });
  }
  close() {
    this.closed = true;
  }
  receive(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  pings() {
    return this.sent.filter(m => m.type === 'ping').length;
  }
}

const doc = Object.assign(new EventTarget(), {
  visibilityState: 'visible' as DocumentVisibilityState,
});
const query = {
  query: 'subscription { x }',
} as unknown as TypedDocument<unknown, undefined>;

const connect = () => {
  const handlers = {
    onData: vi.fn(),
    onFailure: vi.fn(),
    onEstablished: vi.fn(),
  };
  const dispose = subscribe(query, undefined, handlers);
  const ws = FakeSocket.last;
  ws.onopen?.();
  ws.receive({ type: 'connection_ack' });
  return { handlers, dispose, ws };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('location', { protocol: 'http:', host: 'localhost' });
  vi.stubGlobal('window', { document: doc });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.mocked(reportUnauthenticated).mockClear();
});

describe('subscription heartbeat', () => {
  it('pings on the interval and stays up while pongs come back', () => {
    const { handlers, dispose, ws } = connect();
    expect(handlers.onEstablished).toHaveBeenCalledOnce();
    expect(ws.pings()).toBe(0);

    for (let i = 1; i <= 3; i++) {
      vi.advanceTimersByTime(SUBSCRIPTION_PING_INTERVAL_MS);
      expect(ws.pings()).toBe(i);
      ws.receive({ type: 'pong' });
    }
    vi.advanceTimersByTime(SUBSCRIPTION_PONG_TIMEOUT_MS);
    expect(handlers.onFailure).not.toHaveBeenCalled();
    // The document is shared, so a live listener would fire in later tests.
    dispose();
  });

  it('fails the channel when a ping goes unanswered', () => {
    const { handlers, ws } = connect();
    vi.advanceTimersByTime(SUBSCRIPTION_PING_INTERVAL_MS);
    vi.advanceTimersByTime(SUBSCRIPTION_PONG_TIMEOUT_MS - 1);
    expect(handlers.onFailure).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(handlers.onFailure).toHaveBeenCalledOnce();
    // Failed once, and the heartbeat stopped with it.
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(SUBSCRIPTION_PING_INTERVAL_MS * 3);
    expect(handlers.onFailure).toHaveBeenCalledOnce();
    // The socket stays open until the caller disposes it; a frame that still
    // lands on it is dropped.
    ws.receive({ type: 'next', id: '1', payload: { data: { x: 1 } } });
    expect(handlers.onData).not.toHaveBeenCalled();
  });

  it('pings at once when the page becomes visible again', () => {
    const { handlers, ws } = connect();
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(ws.pings()).toBe(1);
    // Only one ping outstanding at a time.
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(ws.pings()).toBe(1);
    vi.advanceTimersByTime(SUBSCRIPTION_PONG_TIMEOUT_MS);
    expect(handlers.onFailure).toHaveBeenCalledOnce();
  });

  it('does not ping before the connection is acknowledged, nor after dispose', () => {
    const handlers = { onData: vi.fn(), onFailure: vi.fn() };
    const dispose = subscribe(query, undefined, handlers);
    const ws = FakeSocket.last;
    ws.onopen?.();
    vi.advanceTimersByTime(SUBSCRIPTION_PING_INTERVAL_MS * 2);
    expect(ws.pings()).toBe(0);

    ws.receive({ type: 'connection_ack' });
    dispose();
    doc.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(SUBSCRIPTION_PING_INTERVAL_MS * 2);
    expect(ws.pings()).toBe(0);
    expect(ws.closed).toBe(true);
    expect(handlers.onFailure).not.toHaveBeenCalled();
  });
});

// A subscribe the server refuses comes back as a `next` frame carrying the
// errors (async-graphql), then `complete`.
describe('a refused subscribe', () => {
  it('raises the re-login modal when the session has expired (OMS-REG-LGN-01.38)', () => {
    const { handlers, dispose, ws } = connect();
    ws.receive({
      type: 'next',
      id: '1',
      payload: { data: null, errors: [{ message: 'Unauthenticated' }] },
    });
    expect(reportUnauthenticated).toHaveBeenCalledOnce();
    expect(handlers.onData).not.toHaveBeenCalled();
    ws.receive({ type: 'complete', id: '1' });
    expect(handlers.onFailure).toHaveBeenCalledOnce();
    dispose();
  });

  it('does not raise it for any other error', () => {
    const { handlers, dispose, ws } = connect();
    ws.receive({
      type: 'next',
      id: '1',
      payload: { data: null, errors: [{ message: 'Forbidden' }] },
    });
    ws.receive({ type: 'complete', id: '1' });
    expect(reportUnauthenticated).not.toHaveBeenCalled();
    expect(handlers.onFailure).toHaveBeenCalledOnce();
    dispose();
  });

  it('does not raise it for a frame with data', () => {
    const { handlers, dispose, ws } = connect();
    ws.receive({ type: 'next', id: '1', payload: { data: { x: 1 } } });
    expect(reportUnauthenticated).not.toHaveBeenCalled();
    expect(handlers.onData).toHaveBeenCalledWith({ x: 1 });
    dispose();
  });

  it('ignores a refusal that lands after dispose', () => {
    const { dispose, ws } = connect();
    dispose();
    ws.receive({
      type: 'next',
      id: '1',
      payload: { data: null, errors: [{ message: 'Unauthenticated' }] },
    });
    expect(reportUnauthenticated).not.toHaveBeenCalled();
  });
});
