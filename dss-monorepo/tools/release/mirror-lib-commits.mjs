#!/usr/bin/env node
// Creates "mirror" commits so release-please releases the apps that depend on
// a changed library. See docs/specs/CD-006.md.
//
// Usage: node mirror-lib-commits.mjs --graph <nx-graph.json>
//          [--remote-ref origin/main] [--max-commits 200]
//          [--range <a>..<b>] [--config <release-please-config.json>] [--dry-run]
//
// By default it looks at a window of the first-parent history of origin/main,
// from the commit that added this tool, so a commit missed by a skipped or
// cancelled run is recovered by the next one. Commits that already have a
// "Mirrors: <sha>" trailer on origin/main are skipped. --range is for manual
// dry runs. Merge commits are expanded into the commits they brought, as
// release-please does; squash and rebase commits are evaluated as they are.

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { expandMerges, mirroredShas, plan, windowFrom } from './lib-dependents.mjs';

const APPS_PREFIX = 'dss-monorepo/apps/';
const TOOL_PATH = 'dss-monorepo/tools/release/mirror-lib-commits.mjs';
const LOG_FORMAT = '--format=%H%x1f%P%x1f%B%x1e';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

function parseLog(raw) {
  return raw
    .split('\x1e')
    .map((entry) => entry.replace(/^\n/, ''))
    .filter(Boolean)
    .map((entry) => {
      const [sha, parents, message] = entry.split('\x1f');
      return { sha, parents: parents.split(' ').filter(Boolean), message };
    });
}

const changedFilesOf = (sha) =>
  git('diff-tree', '--no-commit-id', '--name-only', '-r', '--root', sha).split('\n').filter(Boolean);

const withFiles = (commit) => ({ ...commit, files: changedFilesOf(commit.sha) });

/** Oldest first: the window of remoteRef from the commit that added this tool. */
function windowCommits(remoteRef, maxCommits) {
  // --first-parent: with a merge commit the tool was added by a branch commit
  // that is not in the first-parent window; the merge is.
  const added = git('log', '--first-parent', remoteRef, '--diff-filter=A', '--format=%H', '--', TOOL_PATH)
    .split('\n')
    .filter(Boolean)
    .at(-1);
  const recent = parseLog(git('log', '--first-parent', `--max-count=${maxCommits}`, LOG_FORMAT, remoteRef));
  const wanted = new Set(windowFrom(recent.map((commit) => commit.sha), added));
  return recent.filter((commit) => wanted.has(commit.sha)).reverse();
}

/** The commits a merge brought (no merges, oldest first), as release-please does. */
function broughtBy(merge) {
  return parseLog(git('log', '--no-merges', '--reverse', LOG_FORMAT, `${merge}^1..${merge}`)).map(withFiles);
}

function main() {
  const { values } = parseArgs({
    options: {
      graph: { type: 'string' },
      range: { type: 'string' },
      'remote-ref': { type: 'string', default: 'origin/main' },
      'max-commits': { type: 'string', default: '200' },
      config: { type: 'string', default: '.github/release-please-config.json' },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  const maxCommits = Number.parseInt(values['max-commits'], 10);
  if (!values.graph || !Number.isInteger(maxCommits) || maxCommits < 1) {
    console.error(
      'Usage: mirror-lib-commits.mjs --graph <file> [--remote-ref <ref>] [--max-commits <n>] [--range <a>..<b>] [--config <file>] [--dry-run]',
    );
    process.exit(2);
  }

  const remoteRef = values['remote-ref'];
  const commits = values.range
    ? parseLog(git('log', '--first-parent', '--reverse', LOG_FORMAT, values.range))
    : windowCommits(remoteRef, maxCommits);
  if (commits.length === 0) {
    console.log(`Nothing to mirror: ${values.range ?? remoteRef} has no commits to look at (is the mirror tool in it yet?)`);
    return;
  }

  const graph = JSON.parse(readFileSync(values.graph, 'utf8')).graph;
  const config = JSON.parse(readFileSync(values.config, 'utf8'));
  const appRoots = Object.keys(config.packages).filter((root) => root.startsWith(APPS_PREFIX));
  const alreadyMirrored = mirroredShas(
    git('log', remoteRef, '--grep=^Mirrors: ', '--format=%B%x1e').split('\x1e'),
  );

  const brought = new Map(
    commits.filter((commit) => commit.parents.length > 1).map((merge) => [merge.sha, broughtBy(merge.sha)]),
  );
  const mirrors = plan({
    commits: expandMerges(commits, brought).map((commit) => (commit.files ? commit : withFiles(commit))),
    graph,
    appRoots,
    alreadyMirrored,
  });

  if (values['dry-run']) {
    console.log(JSON.stringify({ source: values.range ?? `${remoteRef} (${commits.length} commits)`, mirrors }, null, 2));
    return;
  }

  for (const entry of mirrors) {
    const files = entry.apps.map((app) => `${app}/.release-deps`);
    for (const file of files) {
      const line = `${entry.sha} ${entry.type}(${entry.lib})\n`;
      appendFileSync(file, existsSync(file) && !readFileSync(file, 'utf8').endsWith('\n') ? `\n${line}` : line);
    }
    git('add', '--', ...files);
    git('commit', '--no-verify', '-m', entry.message);
    console.log(`mirrored ${entry.sha} (${entry.lib}) -> ${entry.apps.join(', ')}`);
  }
  console.log(`${mirrors.length} mirror commit(s) created`);
}

main();
