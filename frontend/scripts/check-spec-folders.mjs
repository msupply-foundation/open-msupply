/*
 * Every spec folder declares its scope, and no two verticals share a stem.
 *
 * Every top-level spec folder, and every nested folder with a README, opens
 * its README with a scope line (`> **Scope: front end.**` or
 * `> **Scope: full stack.**`) as the first line under the heading —
 * AUTHORING.md → Scope. Tools read it to decide what is a vertical and
 * whether it has a server leg. And no two verticals may share a stem (the
 * name with `-` for `/`), since they would share every file named for it
 * outside spec/: a src/sections/ folder, an e2e suite, a workflow.
 *
 * This was check-progress.mjs, which also checked the table in
 * spec/PROGRESS.md against the tree. The table is gone: every cell only
 * recorded whether a file was present, and PRs that added a file without
 * ticking its cell kept failing CI.
 */
import { existsSync } from 'node:fs';
import { specFolders, stemClashes } from './spec-verticals.mjs';

const SPEC_DIR = '../spec';

// spec/ is not published to the public mirror (.github/mirror/rules.txt), so
// there is nothing to check there — skip rather than fail, or `pnpm check`
// could never pass in the public repo.
if (!existsSync(SPEC_DIR)) {
  console.log('spec folders skipped — no spec/ in this tree');
  process.exit(0);
}

const folders = specFolders(SPEC_DIR);

const scopeProblems = folders
  .filter(({ scope }) => scope === null)
  .map(({ name, readme }) =>
    readme
      ? `${name}: README.md has no scope line under its heading`
      : `${name}: no README.md`
  );

const clashes = stemClashes(folders.filter(({ scope }) => scope !== null));

if (scopeProblems.length > 0)
  console.error(
    `Spec folders without a scope line:\n  ${scopeProblems.join('\n  ')}\n\n` +
      'Open the README with `> **Scope: front end.**` or `> **Scope: full stack.**` (see spec/AUTHORING.md → Scope).'
  );
if (clashes.length > 0)
  console.error(
    `Verticals sharing a stem:\n  ${clashes.join('\n  ')}\n\n` +
      'Rename one of them (see spec/AUTHORING.md → Nested verticals).'
  );
if (scopeProblems.length > 0 || clashes.length > 0) process.exit(1);

console.log(
  `spec folders OK — ${folders.length} folder(s) declare their scope; no two verticals share a stem`
);
