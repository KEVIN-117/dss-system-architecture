// Pure helpers (no I/O) to decide which apps need a mirror commit when a
// monorepo library changes. See docs/specs/CD-006.md.

const MONOREPO_DIR = 'dss-monorepo';
const RELEASABLE_TYPES = new Set(['feat', 'fix', 'perf']);
const SUBJECT = /^(\w+)(?:\(([^)\r\n]*)\))?(!)?: (\S.*)$/;
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE: /m;
const MIRROR_TRAILER = /^Mirrors: ([0-9a-f]{7,40})\s*$/gm;

/** Parses the first line of a conventional commit message, or returns null. */
export function parseConventional(message) {
  const text = String(message ?? '');
  const [subject = ''] = text.split(/\r?\n/, 1);
  const match = SUBJECT.exec(subject.trim());
  if (!match) return null;
  const [, type, scope, bang, description] = match;
  return {
    type,
    scope: scope ?? null,
    breaking: Boolean(bang) || BREAKING_FOOTER.test(text),
    description: description.trim(),
  };
}

export function isReleasable(parsed) {
  return Boolean(parsed) && (parsed.breaking || RELEASABLE_TYPES.has(parsed.type));
}

export function isMirrorCommit(message) {
  return new RegExp(MIRROR_TRAILER.source, 'm').test(String(message ?? ''));
}

export function isReleaseCommit(message) {
  return /^chore\(main\): release\b/.test(String(message ?? ''));
}

/** Shas that already have a mirror among the given commit messages. */
export function mirroredShas(messages) {
  const shas = new Set();
  for (const message of messages) {
    for (const match of String(message ?? '').matchAll(MIRROR_TRAILER)) shas.add(match[1]);
  }
  return shas;
}

const repoRoot = (node) => `${MONOREPO_DIR}/${node.data.root}`;
const under = (file, root) => file === root || file.startsWith(`${root}/`);
const baseName = (root) => root.split('/').at(-1);

const libsOf = (graph, changedFiles) =>
  Object.entries(graph.nodes)
    .filter(([, node]) => node.type === 'lib' && changedFiles.some((file) => under(file, repoRoot(node))))
    .map(([name, node]) => ({ name, lib: baseName(node.data.root) }))
    .sort((a, b) => a.lib.localeCompare(b.lib));

/** Names (folder basenames) of the libs whose folder contains a changed file. */
export function touchedLibs({ graph, changedFiles }) {
  return libsOf(graph, changedFiles).map(({ lib }) => lib);
}

/** Repo-relative roots of the app nodes that depend, transitively, on the given node. */
function appsReaching(graph, start) {
  const dependents = new Map();
  for (const [source, targets] of Object.entries(graph.dependencies ?? {})) {
    for (const { target } of targets) {
      if (!dependents.has(target)) dependents.set(target, new Set());
      dependents.get(target).add(source);
    }
  }
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    for (const dependent of dependents.get(queue.shift()) ?? []) {
      if (!seen.has(dependent)) {
        seen.add(dependent);
        queue.push(dependent);
      }
    }
  }
  return new Set(
    Object.entries(graph.nodes)
      .filter(([name, node]) => seen.has(name) && node.type === 'app')
      .map(([, node]) => repoRoot(node)),
  );
}

/**
 * For each app (repo-relative root from appRoots) that depends, directly or
 * transitively, on a touched lib and that the commit did not touch itself:
 * the lib that reaches it. When several do, the first alphabetically.
 */
export function appScopes({ graph, changedFiles, appRoots }) {
  const scopes = new Map();
  for (const { name, lib } of libsOf(graph, changedFiles)) {
    const reached = appsReaching(graph, name);
    for (const root of appRoots) {
      if (reached.has(root) && !scopes.has(root) && !changedFiles.some((file) => under(file, root))) {
        scopes.set(root, lib);
      }
    }
  }
  return scopes;
}

/** Apps that need a mirror commit (see appScopes). */
export function appsToMirror({ graph, changedFiles, appRoots }) {
  return [...appScopes({ graph, changedFiles, appRoots }).keys()].sort();
}

/** Commit message of the mirror commit, ending with the Mirrors trailer. */
export function mirrorMessage({ sha, type, breaking, description }, lib) {
  const subject = `${type}(${lib})${breaking ? '!' : ''}: ${description}`;
  const footer = breaking ? `BREAKING CHANGE: ${description}\n` : '';
  return `${subject}\n\n${footer}Mirrors: ${sha}\n`;
}

/**
 * Mirror commits to create for a list of commits (oldest first). A commit
 * yields one mirror per scope (lib) among its affected apps.
 * @param {{ commits: {sha: string, message: string, files: string[]}[], graph: object,
 *   appRoots: string[], alreadyMirrored: Set<string> | string[] }} input
 */
export function plan({ commits, graph, appRoots, alreadyMirrored }) {
  const done = new Set(alreadyMirrored);
  const mirrors = [];
  for (const { sha, message, files } of commits) {
    if (isMirrorCommit(message) || isReleaseCommit(message) || done.has(sha)) continue;
    const parsed = parseConventional(message);
    if (!isReleasable(parsed)) continue;
    const groups = new Map();
    for (const [app, lib] of appScopes({ graph, changedFiles: files, appRoots })) {
      groups.set(lib, [...(groups.get(lib) ?? []), app]);
    }
    for (const lib of [...groups.keys()].sort()) {
      mirrors.push({
        sha,
        type: parsed.type,
        breaking: parsed.breaking,
        lib,
        apps: groups.get(lib).sort(),
        message: mirrorMessage({ sha, ...parsed }, lib),
      });
    }
  }
  return mirrors;
}

/**
 * Shas to process, oldest first. recentFirstParentShas is newest first (the
 * last N commits of the first-parent history). Cuts inclusively at the commit
 * that added the mirror tool when it is inside the window; uses the whole
 * window when it is older; processes nothing when the tool does not exist yet.
 */
export function windowFrom(recentFirstParentShas, toolAddedSha) {
  if (!toolAddedSha) return [];
  const cut = recentFirstParentShas.indexOf(toolAddedSha);
  return (cut === -1 ? [...recentFirstParentShas] : recentFirstParentShas.slice(0, cut + 1)).reverse();
}

/**
 * Like release-please, a merge commit (more than one parent) is not evaluated:
 * the commits it brought are (broughtByMerge: merge sha -> commits, oldest
 * first). Commits with a single parent (squash, rebase) pass through.
 * @param {{sha: string, parents?: string[]}[]} commits oldest first
 * @param {Map<string, object[]>} broughtByMerge
 */
export function expandMerges(commits, broughtByMerge) {
  return commits.flatMap((commit) =>
    (commit.parents ?? []).length > 1 ? (broughtByMerge.get(commit.sha) ?? []) : [commit],
  );
}
