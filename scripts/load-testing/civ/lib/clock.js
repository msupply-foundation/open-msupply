// The run's timeline: which step (multiplier) is on, and when sync runs end.
//
// Everything is measured from data.t0, the moment setup() finished, which every VU shares. A sync run
// is simulated: coms-v3's sync with legacy mSupply is switched off, so no real run happens. What the
// test copies is its effect on the browser (#3352): when a run ends, every open tab re-reads its data
// in the same half-second. setup() builds the run times once, so every tab fires at the same instant.
import { config, } from './config.js';
import { row } from './rates.js';
import { seeded, expGap } from './random.js';

export const stepMs = () => config.stepMinutes * 60 * 1000;
export const totalMs = () => (config.mode === 'smoke' ? 0 : config.steps.length * stepMs());

export function stepIndexAt(t0, now = Date.now()) {
  return Math.min(config.steps.length - 1, Math.max(0, Math.floor((now - t0) / stepMs())));
}
export const multiplierAt = (t0, now = Date.now()) => config.steps[stepIndexAt(t0, now)];
export const stepTag = m => `x${m}`;

// Ramping-VUs stages: each step adds its tabs over stepRampSeconds, then holds.
export function tabStages() {
  const stages = [];
  const ramp = Math.min(config.stepRampSeconds, config.stepMinutes * 60 - 1);
  for (const m of config.steps) {
    const target = Math.round(config.tabsAt1x * m);
    stages.push({ duration: `${ramp}s`, target });
    stages.push({ duration: `${config.stepMinutes * 60 - ramp}s`, target });
  }
  return stages;
}

// Sync run ends, in ms after t0. Scheduled runs every syncEverySeconds; Sync Now presses arrive at the
// workload's rate times the step's multiplier, and a press starts a run with probability
// syncRunsPerPress (#3352: 1,838 runs from 2,785 presses). A run lasts syncRunSeconds; a press while
// one is running starts nothing, and a pressed run restarts the scheduled timer (#3352).
export function syncSchedule() {
  const rnd = seeded(config.syncSeed);
  const total = totalMs() / 1000;
  const every = config.syncEverySeconds;
  const runLen = config.syncRunSeconds;
  const pressRate = t => (row('syncNow') * config.steps[Math.min(config.steps.length - 1, Math.floor(t / (config.stepMinutes * 60)))]) / 3600;
  const ends = [];
  const presses = [];
  let runningUntil = -1;
  let nextScheduled = rnd() * every; // the timer's phase when the test starts
  let nextPress = expGap(pressRate(0), rnd);
  const start = t => {
    ends.push(Math.round((t + runLen) * 1000));
    runningUntil = t + runLen;
    nextScheduled = t + every;
  };
  for (;;) {
    const t = Math.min(nextPress, nextScheduled);
    if (t >= total) break;
    if (t === nextPress) {
      presses.push(Math.round(t * 1000));
      if (t >= runningUntil && rnd() < config.syncRunsPerPress) start(t);
      nextPress = t + expGap(pressRate(t), rnd);
    } else if (t >= runningUntil) {
      start(t);
    } else {
      nextScheduled = runningUntil;
    }
  }
  return { ends, presses };
}
