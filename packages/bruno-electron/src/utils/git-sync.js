const fs = require('fs');
const path = require('path');
const simpleGit = require('simple-git');

const SECRET_PATTERN = new RegExp(
  [
    'eyJ[\\w-]{8,}\\.eyJ[\\w-]{8,}', // JWT
    'APA91[\\w-]{40,}', // push device token
    'Bearer (?!\\{\\{)[\\w.~+/=-]{16,}',
    '(?:[Pp]assword|PASSWORD|[Pp]wd|[Ss]ecret|SECRET|[Aa]pi[_-]?[Kk]ey|API_KEY)\\\\?["\']?\\s*[:=]\\s*\\\\?["\'](?!\\{\\{|string\\b|REDACTED)[^"\'\\\\]{4,}'
  ].join('|')
);

const open = (baseDir) => simpleGit({ baseDir, config: ['core.longpaths=true', 'core.quotepath=off'], timeout: { block: 120000 } });

const findRoot = (dir) => {
  if (!dir) return null;
  let current = path.resolve(dir);
  while (!fs.existsSync(path.join(current, '.git'))) {
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
  return current;
};

const isBusy = (root) => ['rebase-merge', 'rebase-apply', 'MERGE_HEAD'].some((name) => fs.existsSync(path.join(root, '.git', name)));

const getSyncStatus = async (dir) => {
  const root = findRoot(dir);
  if (!root) return { root: null };
  const status = await open(root).status(['--untracked-files=all']);
  return {
    root,
    branch: status.current,
    tracking: status.tracking,
    ahead: status.ahead,
    behind: status.behind,
    files: status.files.map((file) => ({
      path: file.path,
      state: file.index === '?' ? 'new' : [file.index, file.working_dir].includes('D') ? 'deleted' : 'changed'
    }))
  };
};

const findSecrets = async (git) => {
  const diff = await git.diff(['--cached', '-U0', '--no-color']);
  const files = new Set();
  let file = '';
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) file = line.replace(/^\+\+\+ (b\/)?/, '').trim();
    else if (line.startsWith('+') && SECRET_PATTERN.test(line)) files.add(file);
  }
  return [...files];
};

// Commit everything, pull with rebase, push. Expected problems come back as { ok: false }.
const commitAndSync = async (dir, { message, allowSecrets = false } = {}) => {
  const root = findRoot(dir);
  if (!root) return { ok: false, error: 'This workspace is not inside a Git repository.' };
  if (isBusy(root)) return { ok: false, error: 'A merge or rebase is unfinished. Finish or abort it first.' };

  const git = open(root);
  await git.raw(['add', '-A']);

  let committed = false;
  if ((await git.diff(['--cached', '--name-only'])).trim()) {
    if (!allowSecrets) {
      const secretFiles = await findSecrets(git);
      if (secretFiles.length) {
        await git.raw(['reset', '-q']);
        return { ok: false, error: 'These files seem to contain a password or token. Nothing was committed.', secretFiles };
      }
    }
    await git.commit((message || '').trim() || `Sync from Bruno ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`);
    committed = true;
  }

  const kept = committed ? ' Your commit is saved on this PC but not pushed.' : '';
  try {
    await git.raw(['pull', '--rebase']);
  } catch (error) {
    if (isBusy(root)) {
      await git.raw(['rebase', '--abort']);
      return { ok: false, committed, error: `The remote changed the same lines.${kept} Resolve with "git pull --rebase".` };
    }
    return { ok: false, committed, error: `Pull failed.${kept} ${error.message}` };
  }

  try {
    await git.raw(['push']);
  } catch (error) {
    return { ok: false, committed, error: `Push failed.${kept} ${error.message}` };
  }

  return { ok: true, committed };
};

module.exports = { getSyncStatus, commitAndSync };
