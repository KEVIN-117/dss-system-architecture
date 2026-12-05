#!/usr/bin/env node
// Creates "mirror" commits so release-please releases the apps that depend on
// a changed library. See docs/specs/CD-006.md.
//
// Usage: node mirror-lib-commits.mjs --graph <nx-graph.json> --range <a>..<b>
//          [--config <release-please-config.json>] [--dry-run]

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import {
  appsToMirror,
  isMirrorCommit,
  isReleasable,
  isReleaseCommit,
  mirrorMessage,
  mirroredShas,
  parseCommit,
  touchedLibs,
} from './lib-dependents.mjs';

const NULL_SHA = /^0+$/;
const APPS_PREFIX = 'dss-monorepo/apps/';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

function resolveRange(range) {
  const [before, after] = range.split('..');
  if (!before || !after || NULL_SHA.test(before)) return 'HEAD~1..HEAD';
  try {
    git('rev-parse', '--verify', '--quiet', `${before}^{commit}`);
    git('rev-parse', '--verify', '--quiet', `${after}^{commit}`);
    git('merge-base', '--is-ancestor', before, after);
    return range;
  } catch {
    return 'HEAD~1..HEAD';
  }
}

function listCommits(range) {
  const raw = git('log', '--reverse', '--format=%H%x1f%B%x1e', range);
  return raw
    .split('\x1e')
    .map((entry) => entry.replace(/^\n/, ''))
    .filter(Boolean)
    .map((entry) => {
      const [sha, message] = entry.split('\x1f');
      return { sha, message };
    });
}

const changedFilesOf = (sha) =>
  git('diff-tree', '--no-commit-id', '--name-only', '-r', '--root', sha).split('\n').filter(Boolean);

function main() {
  const { values } = parseArgs({
    options: {
      graph: { type: 'string' },
      range: { type: 'string' },
      config: { type: 'string', default: '.github/release-please-config.json' },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  if (!values.graph || !values.range) {
    console.error('Usage: mirror-lib-commits.mjs --graph <file> --range <a>..<b> [--config <file>] [--dry-run]');
    process.exit(2);
  }

  const graph = JSON.parse(readFileSync(values.graph, 'utf8')).graph;
  const config = JSON.parse(readFileSync(values.config, 'utf8'));
  const appRoots = Object.keys(config.packages).filter((root) => root.startsWith(APPS_PREFIX));
  const range = resolveRange(values.range);
  const alreadyMirrored = mirroredShas(
    git('log', 'HEAD', '--grep=^Mirrors: ', '--format=%B%x1e').split('\x1e'),
  );

  const plan = [];
  for (const commit of listCommits(range)) {
    if (isMirrorCommit(commit.message) || isReleaseCommit(commit.message)) continue;
    if (alreadyMirrored.has(commit.sha)) continue;
    const parsed = parseCommit(commit.message);
    if (!isReleasable(parsed)) continue;
    const changedFiles = changedFilesOf(commit.sha);
    const [lib] = touchedLibs({ graph, changedFiles });
    if (!lib) continue;
    const apps = appsToMirror({ graph, changedFiles, appRoots });
    if (apps.length === 0) continue;
    plan.push({
      sha: commit.sha,
      type: parsed.type,
      breaking: parsed.breaking,
      lib,
      apps,
      message: mirrorMessage({ sha: commit.sha, ...parsed }, lib),
    });
  }

  if (values['dry-run']) {
    console.log(JSON.stringify({ range, mirrors: plan }, null, 2));
    return;
  }

  for (const entry of plan) {
    const files = entry.apps.map((app) => `${app}/.release-deps`);
    for (const file of files) {
      const line = `${entry.sha} ${entry.type}(${entry.lib})\n`;
      appendFileSync(file, existsSync(file) && !readFileSync(file, 'utf8').endsWith('\n') ? `\n${line}` : line);
    }
    git('add', '--', ...files);
    git('commit', '--no-verify', '-m', entry.message);
    console.log(`mirrored ${entry.sha} -> ${entry.apps.join(', ')}`);
  }
  console.log(`${plan.length} mirror commit(s) created`);
}

main();
