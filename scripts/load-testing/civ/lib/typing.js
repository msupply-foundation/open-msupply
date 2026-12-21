// How a person types into a search box, and which keys reach the server (#3359). No k6 imports, so
// node can check it (setup/README.md, "Typing").
//
// `how` is one kind's entry in typing.json, from central's logs (setup/typing_from_logs.py):
//   - typedLength: how many characters people type, as [[length, share], ...]
//   - keyGap: the gaps between keys, lognormal: each run draws a pace, median x e^(paceSpread x N),
//     then each gap is pace x e^(spread x N)
//   - pastedShare (patients): runs where the whole code arrives at once, pasted or scanned
// The screen waits `waitMs` after a key before it searches, so a key sends a search only when the
// next key is at least that long coming; the last key always sends one.

// The logs' runs break at 10 s without a search, so no gap within a run is longer.
const MAX_GAP_MS = 10000;

function gauss(rnd) {
  const u = 1 - rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}

export function typedLength(how, max, rnd = Math.random) {
  let r = rnd();
  for (const [n, share] of how.typedLength) {
    r -= share;
    if (r < 0) return Math.max(1, Math.min(n, max));
  }
  return Math.max(1, max);
}

export function keyGapsMs(count, gap, rnd = Math.random) {
  const pace = Math.log(gap.medianMs) + gap.paceSpread * gauss(rnd);
  const gaps = [];
  for (let i = 0; i < count; i++) gaps.push(Math.min(MAX_GAP_MS, Math.exp(pace + gap.spread * gauss(rnd))));
  return gaps;
}

// The keys typed into the box for `text`, in order: { prefix, gapMs (to the next key; null after the
// last), sends }. A pasted run is one key holding the whole text.
export function typingPlan(text, how, waitMs, rnd = Math.random) {
  if (!text) return [];
  if (how.pastedShare && rnd() < how.pastedShare) return [{ prefix: text, gapMs: null, sends: true }];
  const n = typedLength(how, text.length, rnd);
  const gaps = keyGapsMs(n - 1, how.keyGap, rnd);
  const keys = [];
  for (let i = 1; i <= n; i++) {
    const gapMs = i < n ? gaps[i - 1] : null;
    keys.push({ prefix: text.slice(0, i), gapMs, sends: gapMs === null || gapMs >= waitMs });
  }
  return keys;
}
