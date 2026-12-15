// Seeded and unseeded random helpers.

// mulberry32: a small seeded PRNG, so setup() builds the same sync schedule for the same seed.
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = list => list[Math.floor(Math.random() * list.length)];
export const between = (min, max) => min + Math.random() * (max - min);
// Exponential gap for a Poisson process of `ratePerSecond`.
export const expGap = (ratePerSecond, rnd = Math.random) => -Math.log(1 - rnd()) / ratePerSecond;
// A whole number with the given mean: 2.55 gives 2 or 3, 3 more often than 2... in proportion.
export function roundRandom(mean) {
  const f = Math.floor(mean);
  return f + (Math.random() < mean - f ? 1 : 0);
}
// Weighted choice from { key: weight }.
export function weighted(weights) {
  let total = 0;
  for (const k in weights) total += weights[k];
  let r = Math.random() * total;
  for (const k in weights) {
    r -= weights[k];
    if (r < 0) return k;
  }
  return Object.keys(weights)[0];
}
