import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  appsToMirror,
  expandMerges,
  isMirrorCommit,
  isReleasable,
  isReleaseCommit,
  mirrorMessage,
  mirroredShas,
  parseConventional,
  plan,
  touchedLibs,
  windowFrom,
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
    // As in the real graph: e2e projects are apps that are not in appRoots.
    '@dss-monorepo/landing-e2e': node('app', 'apps/landing-e2e'),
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

  it('does not read bullets of the body when the subject is not conventional', () => {
    assert.equal(parseConventional('TBL-109: titulo (#681)\n\n* feat(design-system): uno'), null);
  });
});

describe('isReleasable', () => {
  const cases = [
    ['feat: a', true],
    ['fix(x): a', true],
    ['perf(x): a', true],
    ['chore!: a', true],
    ['refactor(x): a\n\nBREAKING CHANGE: rompe', true],
    ['chore: a', false],
    ['ci: a', false],
    ['docs: a', false],
    ['refactor: a', false],
    ['test: a', false],
    ['build: a', false],
    ['style: a', false],
    ['TBL-109: titulo (#681)\n\n* feat(design-system): uno', false],
  ];
  for (const [message, expected] of cases) {
    it(`${JSON.stringify(message.split('\n')[0])} -> ${expected}`, () => {
      assert.equal(isReleasable(parseConventional(message)), expected);
    });
  }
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

describe('plan', () => {
  const AA = 'dss-monorepo/libs/ui/academic-analytics/src/index.ts';
  const DS = 'dss-monorepo/libs/ui/design-system/src/index.ts';
  const run = (commits, alreadyMirrored = new Set()) =>
    plan({ commits, graph: buildGraph(), appRoots: APP_ROOTS, alreadyMirrored });

  it('mirrors a releasable lib commit', () => {
    const sha = 'a'.repeat(40);
    const [mirror, ...rest] = run([{ sha, message: 'feat(academic-analytics): x (TBL-1)', files: [AA] }]);
    assert.equal(rest.length, 0);
    assert.equal(mirror.sha, sha);
    assert.equal(mirror.lib, 'academic-analytics');
    assert.deepEqual(roots(mirror.apps), [
      'decano-dashboard',
      'director-dashboard',
      'olap-workspace',
      'rector-dashboard',
    ]);
    assert.equal(mirror.message, `feat(academic-analytics): x (TBL-1)\n\nMirrors: ${sha}\n`);
  });

  it('skips mirrors, release commits, already mirrored shas, non releasable and non conventional', () => {
    const commits = [
      { sha: '1111111', message: 'feat(a): x\n\nMirrors: 9999999\n', files: [AA] },
      { sha: '2222222', message: 'chore(main): release bff 1.0.0 (#1)', files: [AA] },
      { sha: '3333333', message: 'feat(a): x', files: [AA] },
      { sha: '4444444', message: 'chore: x', files: [AA] },
      { sha: '5555555', message: 'TBL-109: titulo (#681)\n\n* feat(design-system): uno', files: [DS] },
    ];
    assert.deepEqual(run(commits, new Set(['3333333'])), []);
  });

  it('a commit that only touches an app has no mirror', () => {
    const commits = [{ sha: '6666666', message: 'feat(landing): x', files: ['dss-monorepo/apps/landing/src/a.ts'] }];
    assert.deepEqual(run(commits), []);
  });

  it('keeps the breaking marker', () => {
    const [mirror] = run([{ sha: '7777777', message: 'fix(academic-analytics)!: x', files: [AA] }]);
    assert.equal(mirror.breaking, true);
    assert.match(mirror.message, /^fix\(academic-analytics\)!: x\n/);
  });

  it('scopes each app to the first touched lib (alphabetical) that reaches it', () => {
    const mirrors = run([{ sha: '8888888', message: 'feat(ui): x', files: [AA, DS] }]);
    const byLib = Object.fromEntries(mirrors.map((m) => [m.lib, roots(m.apps)]));
    assert.deepEqual(byLib, {
      'academic-analytics': ['decano-dashboard', 'director-dashboard', 'olap-workspace', 'rector-dashboard'],
      'design-system': ['admin-portal', 'docs-portal', 'landing'],
    });
    for (const m of mirrors) {
      assert.equal(m.message, `feat(${m.lib}): x\n\nMirrors: 8888888\n`);
    }
  });
});

describe('windowFrom', () => {
  const recent = ['e', 'd', 'c', 'b', 'a']; // newest first

  it('cuts inclusively at the commit that added the tool when it is inside the window', () => {
    assert.deepEqual(windowFrom(recent, 'c'), ['c', 'd', 'e']);
  });

  it('uses the whole window when the commit is outside the last N', () => {
    assert.deepEqual(windowFrom(recent, 'zzz'), ['a', 'b', 'c', 'd', 'e']);
  });

  it('processes nothing when the tool was never added', () => {
    assert.deepEqual(windowFrom(recent, undefined), []);
    assert.deepEqual(windowFrom(recent, null), []);
  });
});

describe('expandMerges', () => {
  const AA = 'dss-monorepo/libs/ui/academic-analytics/src/index.ts';
  const inner = 'b'.repeat(40);
  const merge = 'm'.repeat(40);
  const mergeCommit = {
    sha: merge,
    message: 'Merge pull request #689 from KEVIN-117/feature/x\n\nfeat(academic-analytics): x',
    files: [AA],
    parents: ['p1', 'p2'],
  };
  const innerCommit = { sha: inner, message: 'feat(academic-analytics): x (TBL-1)', files: [AA], parents: ['p1'] };
  const run = (alreadyMirrored = new Set()) =>
    plan({
      commits: expandMerges([mergeCommit], new Map([[merge, [innerCommit]]])),
      graph: buildGraph(),
      appRoots: APP_ROOTS,
      alreadyMirrored,
    });

  it('replaces a merge by the commits it brought, in order', () => {
    const plain = { sha: 'c'.repeat(40), message: 'fix: y', files: [], parents: ['p0'] };
    const out = expandMerges([plain, mergeCommit], new Map([[merge, [innerCommit]]]));
    assert.deepEqual(
      out.map((c) => c.sha),
      [plain.sha, inner],
    );
  });

  it('a feat in a lib inside a merge mirrors the inner sha, never the merge', () => {
    const mirrors = run();
    assert.equal(mirrors.length, 1);
    assert.equal(mirrors[0].sha, inner);
    assert.match(mirrors[0].message, new RegExp(`Mirrors: ${inner}\n$`));
    assert.doesNotMatch(mirrors[0].message, /Merge pull request/);
  });

  it('an inner commit already mirrored is not repeated', () => {
    assert.deepEqual(run(new Set([inner])), []);
  });

  it('the merge itself never yields a mirror even if its message is conventional', () => {
    const conventionalMerge = { ...mergeCommit, message: 'feat(academic-analytics): x' };
    const mirrors = plan({
      commits: expandMerges([conventionalMerge], new Map([[merge, []]])),
      graph: buildGraph(),
      appRoots: APP_ROOTS,
      alreadyMirrored: new Set(),
    });
    assert.deepEqual(mirrors, []);
  });

  it('squash and rebase commits (one parent) pass through unchanged', () => {
    const squash = { sha: 'd'.repeat(40), message: 'feat(academic-analytics): x', files: [AA], parents: ['p0'] };
    assert.deepEqual(expandMerges([squash], new Map()), [squash]);
  });
});
