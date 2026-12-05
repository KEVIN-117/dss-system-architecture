// Pure helpers (no I/O) to decide which apps need a mirror commit when a
// monorepo library changes. See docs/specs/CD-006.md.

const MONOREPO_DIR = 'dss-monorepo';
const RELEASABLE_TYPES = new Set(['feat', 'fix', 'perf']);
const TYPE_PRIORITY = ['feat', 'fix', 'perf'];
const SUBJECT = /^(\w+)(?:\(([^)\r\n]*)\))?(!)?: (\S.*)$/;
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE: /m;
const MIRROR_TRAILER = /^Mirrors: ([0-9a-f]{7,40})\s*$/gm;

function parseLine(line, fullMessage) {
  const match = SUBJECT.exec(line.trim());
  if (!match) return null;
  const [, type, scope, bang, description] = match;
  return {
    type,
    scope: scope ?? null,
    breaking: Boolean(bang) || BREAKING_FOOTER.test(fullMessage),
    description: description.trim(),
  };
}

/** Parses the first line of a conventional commit message, or returns null. */
export function parseConventional(message) {
  const [subject = ''] = String(message ?? '').split(/\r?\n/, 1);
  return parseLine(subject, String(message ?? ''));
}

/**
 * Like parseConventional, but squash merges whose title is not conventional
 * are searched for their "* type(scope): ..." bullets. Picks the most
 * relevant one: breaking first, then feat, fix, perf.
 */
export function parseCommit(message) {
  const direct = parseConventional(message);
  if (direct) return direct;
  const text = String(message ?? '');
  const candidates = text
    .split(/\r?\n/)
    .filter((line) => /^[*-] /.test(line))
    .map((line) => parseLine(line.slice(2), text))
    .filter(Boolean);
  const rank = (c) => (c.breaking ? -1 : TYPE_PRIORITY.indexOf(c.type) === -1 ? 99 : TYPE_PRIORITY.indexOf(c.type));
  return [...candidates].sort((a, b) => rank(a) - rank(b))[0] ?? null;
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

/** Names (folder basenames) of the libs whose folder contains a changed file. */
export function touchedLibs({ graph, changedFiles }) {
  return Object.values(graph.nodes)
    .filter((node) => node.type === 'lib' && changedFiles.some((file) => under(file, repoRoot(node))))
    .map((node) => baseName(node.data.root))
    .sort();
}

/**
 * Apps (repo-relative roots from appRoots) that depend, directly or
 * transitively, on a touched lib and that the commit did not touch itself.
 */
export function appsToMirror({ graph, changedFiles, appRoots }) {
  const nodes = Object.entries(graph.nodes);
  const queue = nodes
    .filter(([, node]) => node.type === 'lib' && changedFiles.some((file) => under(file, repoRoot(node))))
    .map(([name]) => name);
  if (queue.length === 0) return [];

  const dependents = new Map();
  for (const [source, targets] of Object.entries(graph.dependencies ?? {})) {
    for (const { target } of targets) {
      if (!dependents.has(target)) dependents.set(target, new Set());
      dependents.get(target).add(source);
    }
  }

  const seen = new Set(queue);
  while (queue.length > 0) {
    for (const dependent of dependents.get(queue.shift()) ?? []) {
      if (!seen.has(dependent)) {
        seen.add(dependent);
        queue.push(dependent);
      }
    }
  }

  const reached = new Set(
    nodes.filter(([name, node]) => seen.has(name) && node.type === 'app').map(([, node]) => repoRoot(node)),
  );
  return appRoots
    .filter((root) => reached.has(root) && !changedFiles.some((file) => under(file, root)))
    .sort();
}

/** Commit message of the mirror commit, ending with the Mirrors trailer. */
export function mirrorMessage({ sha, type, breaking, description }, lib) {
  const subject = `${type}(${lib})${breaking ? '!' : ''}: ${description}`;
  const footer = breaking ? `BREAKING CHANGE: ${description}\n` : '';
  return `${subject}\n\n${footer}Mirrors: ${sha}\n`;
}
