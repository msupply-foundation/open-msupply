// The files the test reads. k6 2.x resolves a relative open() path from the module that is running
// (lib/ when config.js calls it), so relative paths are resolved here, against this file's folder,
// with import.meta.resolve. Paths given in env vars are relative to this folder, or absolute.
const here = rel => import.meta.resolve(`./${rel.replace(/^\.\//, '')}`);

function readText(path, what) {
  try {
    return open(path);
  } catch (_e) {
    throw new Error(`${what} not found at ${path}. Copy the example beside it and fill it in (README, "What to fill in").`);
  }
}

export function readJson(path, what) {
  return JSON.parse(readText(path.startsWith('/') ? path : here(path), what));
}

export const workloadFile = JSON.parse(readText(here('workload.json'), 'workload.json'));
export const typingFile = JSON.parse(readText(here('typing.json'), 'typing.json'));
