// The files the test reads. Kept beside civ.js on purpose: k6 versions differ on whether open()
// resolves a relative path from the entry script or from the module calling it, and here both are
// this folder. Paths given in env vars are relative to this folder, or absolute.
function readText(path, what) {
  try {
    return open(path);
  } catch (_e) {
    throw new Error(`${what} not found at ${path}. Copy the example beside it and fill it in (README, "What to fill in").`);
  }
}

export function readJson(path, what) {
  return JSON.parse(readText(path.startsWith('/') ? path : `./${path.replace(/^\.\//, '')}`, what));
}

export const workloadFile = JSON.parse(readText('./workload.json', 'workload.json'));
