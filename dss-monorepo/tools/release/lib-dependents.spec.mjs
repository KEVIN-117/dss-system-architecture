import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  appsToMirror,
  isMirrorCommit,
  isReleaseCommit,
  mirrorMessage,
  mirroredShas,
  parseCommit,
  parseConventional,
  touchedLibs,
} from './lib-dependents.mjs';

const APP_ROOTS = [
  'dss-monorepo/apps/bff',
  'dss-monorepo/apps/admin-portal',
  'dss-monorepo/apps/director-dashboard',
  'dss-monorepo/apps/decano-dashboard',
  'dss-monorepo/apps/rector-dashboard',
  'dss-monorepo/apps/landing',
  'dss-monorepo/apps/docs-portal',
  'dss-monorepo/apps/olap-workspace',
];

function node(type, root) {
  return { type, data: { root } };
}

function edges(source, ...targets) {
  return targets.map((target) => ({ source, target, type: 'static' }));
}

function buildGraph(extraDeps = {}) {
  const nodes = {
    '@dss-monorepo/bff': node('app', 'apps/bff'),
    '@dss-monorepo/admin-portal': node('app', 'apps/admin-portal'),
    '@dss-monorepo/director-dashboard': node('app', 'apps/director-dashboard'),
    '@dss-monorepo/decano-dashboard': node('app', 'apps/decano-dashboard'),
    '@dss-monorepo/rector-dashboard': node('app', 'apps/rector-dashboard'),
    '@dss-monorepo/landing': node('app', 'apps/landing'),
    '@dss-monorepo/docs-portal': node('app', 'apps/docs-portal'),
    '@dss-monorepo/olap-workspace': node('app', 'apps/olap-workspace'),
    '@dss-monorepo/landing-e2e': node('e2e', 'apps/landing-e2e'),
    'academic-analytics': node('lib', 'libs/ui/academic-analytics'),
    '@dss-monorepo/design-system': node('lib', 'libs/ui/design-system'),
    '@dss-monorepo/auth': node('lib', 'libs/auth'),
  };
  const dependencies = {
    'academic-analytics': edges(
      'academic-analytics',
      '@dss-monorepo/design-system',
      '@dss-monorepo/auth',
      'npm:react',
    ),
    '@dss-monorepo/design-system': [],
    '@dss-monorepo/auth': [],
    '@dss-monorepo/bff': edges('@dss-monorepo/bff', '@dss-monorepo/auth'),
    '@dss-monorepo/admin-portal': edges('@dss-monorepo/admin-portal', '@dss-monorepo/design-system'),
    '@dss-monorepo/director-dashboard': edges('@dss-monorepo/director-dashboard', 'academic-analytics'),
    '@dss-monorepo/decano-dashboard': edges('@dss-monorepo/decano-dashboard', 'academic-analytics'),
    '@dss-monorepo/rector-dashboard': edges('@dss-monorepo/rector-dashboard', 'academic-analytics'),
    '@dss-monorepo/olap-workspace': edges('@dss-monorepo/olap-workspace', 'academic-analytics'),
    '@dss-monorepo/landing': edges('@dss-monorepo/landing', '@dss-monorepo/design-system'),
    '@dss-monorepo/docs-portal': edges('@dss-monorepo/docs-portal', '@dss-monorepo/design-system'),
    '@dss-monorepo/landing-e2e': edges('@dss-monorepo/landing-e2e', '@dss-monorepo/landing'),
    ...extraDeps,
  };
  return { nodes, dependencies };
}

const roots = (apps) => apps.map((a) => a.replace('dss-monorepo/apps/', '')).sort();

describe('parseConventional', () => {
  it('parses type, scope, description', () => {
    assert.deepEqual(parseConventional('feat(academic-analytics): x (TBL-1)\n\ncuerpo'), {
      type: 'feat',
      scope: 'academic-analytics',
      breaking: false,
      description: 'x (TBL-1)',
    });
  });

  it('detects ! and BREAKING CHANGE footer (C5)', () => {
    assert.equal(parseConventional('feat(ui)!: x').breaking, true);
    assert.equal(parseConventional('fix: x\n\nBREAKING CHANGE: cambia la API').breaking, true);
  });

  it('returns null for non conventional messages', () => {
    assert.equal(parseConventional('TBL-109: algo (#681)'), null);
    assert.equal(parseConventional(''), null);
  });
});

describe('parseCommit (squash merges)', () => {
  it('falls back to the bullets of a squash message', () => {
    const msg = 'TBL-109: titulo (#681)\n\n* feat(design-system): uno (TBL-109)\n\ncuerpo\n\n* fix(bff): dos\n';
    assert.deepEqual(parseCommit(msg), {
      type: 'feat',
      scope: 'design-system',
      breaking: false,
      description: 'uno (TBL-109)',
    });
  });

  it('prefers the subject when it is conventional', () => {
    assert.equal(parseCommit('fix(x): a\n\n* feat(y): b').type, 'fix');
  });
});

describe('touchedLibs', () => {
  it('maps files to libs by root', () => {
    const libs = touchedLibs({
      graph: buildGraph(),
      changedFiles: ['dss-monorepo/libs/ui/academic-analytics/src/a.ts', 'README.md'],
    });
    assert.deepEqual(libs, ['academic-analytics']);
  });
});

describe('appsToMirror', () => {
  it('C1: academic-analytics reaches only its four consumers', () => {
    const apps = appsToMirror({
      graph: buildGraph(),
      changedFiles: ['dss-monorepo/libs/ui/academic-analytics/src/index.ts'],
      appRoots: APP_ROOTS,
    });
    assert.deepEqual(roots(apps), ['decano-dashboard', 'director-dashboard', 'olap-workspace', 'rector-dashboard']);
  });

  it('C2: design-system reaches direct and transitive consumers, not bff', () => {
    const apps = appsToMirror({
      graph: buildGraph(),
      changedFiles: ['dss-monorepo/libs/ui/design-system/src/index.ts'],
      appRoots: APP_ROOTS,
    });
    assert.deepEqual(roots(apps), [
      'admin-portal',
      'decano-dashboard',
      'director-dashboard',
      'docs-portal',
      'landing',
      'olap-workspace',
      'rector-dashboard',
    ]);
  });

  it('C3: a commit touching only an app has no mirror', () => {
    const apps = appsToMirror({
      graph: buildGraph(),
      changedFiles: ['dss-monorepo/apps/landing/src/page.tsx'],
      appRoots: APP_ROOTS,
    });
    assert.deepEqual(apps, []);
  });

  it('C4: apps already touched by the commit are excluded', () => {
    const apps = appsToMirror({
      graph: buildGraph(),
      changedFiles: [
        'dss-monorepo/libs/ui/academic-analytics/src/index.ts',
        'dss-monorepo/apps/rector-dashboard/src/x.ts',
      ],
      appRoots: APP_ROOTS,
    });
    assert.deepEqual(roots(apps), ['decano-dashboard', 'director-dashboard', 'olap-workspace']);
  });

  it('C7: a new dependency is picked up from the graph with no config edit', () => {
    const graph = buildGraph();
    graph.dependencies['@dss-monorepo/bff'] = edges('@dss-monorepo/bff', 'academic-analytics');
    const apps = appsToMirror({
      graph,
      changedFiles: ['dss-monorepo/libs/ui/academic-analytics/src/index.ts'],
      appRoots: APP_ROOTS,
    });
    assert.ok(roots(apps).includes('bff'));
  });

  it('ignores e2e projects and apps outside appRoots', () => {
    const apps = appsToMirror({
      graph: buildGraph(),
      changedFiles: ['dss-monorepo/libs/ui/design-system/src/index.ts'],
      appRoots: ['dss-monorepo/apps/landing'],
    });
    assert.deepEqual(roots(apps), ['landing']);
  });
});

describe('mirrorMessage', () => {
  it('C1: same type and description, scoped to the lib, with Mirrors trailer', () => {
    const msg = mirrorMessage(
      { sha: 'abc1234', type: 'feat', breaking: false, description: 'x (TBL-1)' },
      'academic-analytics',
    );
    assert.equal(msg, 'feat(academic-analytics): x (TBL-1)\n\nMirrors: abc1234\n');
  });

  it('C5: keeps the breaking marker', () => {
    const msg = mirrorMessage({ sha: 'abc1234', type: 'fix', breaking: true, description: 'x' }, 'charts');
    assert.match(msg, /^fix\(charts\)!: x\n/);
    assert.match(msg, /^BREAKING CHANGE: /m);
    assert.ok(isMirrorCommit(msg));
  });
});

describe('C6 loop and duplicate protection', () => {
  it('recognizes mirrors and release-please commits', () => {
    assert.equal(isMirrorCommit('feat(a): x\n\nMirrors: abc1234\n'), true);
    assert.equal(isMirrorCommit('feat(a): x'), false);
    assert.equal(isReleaseCommit('chore(main): release bff 1.2.0 (#9)'), true);
    assert.equal(isReleaseCommit('feat: release'), false);
  });

  it('collects the already mirrored shas', () => {
    const set = mirroredShas(['feat(a): x\n\nMirrors: aaa1111\n', 'fix: y', 'fix(b): z\n\nMirrors: bbb2222']);
    assert.deepEqual([...set].sort(), ['aaa1111', 'bbb2222']);
  });
});
