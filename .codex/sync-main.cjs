const { execFileSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');

function git(...args) {
  return execFileSync('git', args, {
    cwd: path.resolve(__dirname, '..'),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }
  }).trim();
}

function synchronize() {
  const branch = git('branch', '--show-current');
  if (branch !== 'main') {
    return 'Branche de travail ou révision détachée. Conserver le travail et vérifier origin/main avant intégration.';
  }
  const operations = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-apply', 'rebase-merge', 'sequencer', 'BISECT_LOG', 'index.lock'];
  const gitDir = git('rev-parse', '--absolute-git-dir');
  function busy() {
    return operations.some(name => existsSync(path.join(gitDir, name))) ||
      git('branch', '--show-current') !== 'main' ||
      git('status', '--porcelain', '--untracked-files=normal') !== '';
  }
  if (busy()) return 'Synchronisation suspendue. Travail local ou opération Git en cours.';
  git('fetch', '--no-tags', 'origin', 'refs/heads/main:refs/remotes/origin/main');
  const target = git('rev-parse', 'origin/main');
  if (busy()) return 'Synchronisation suspendue. Le dossier a changé pendant la vérification.';
  if (git('rev-parse', 'HEAD') !== target) {
    if (git('merge-base', 'HEAD', target) !== git('rev-parse', 'HEAD')) {
      return 'Synchronisation suspendue. Commits locaux à conserver sur main.';
    }
    git('merge', '--ff-only', '--no-overwrite-ignore', target);
  }
  return 'TIRATITI synchronisé sur main ' + git('rev-parse', '--short', 'HEAD');
}

try {
  console.log(synchronize());
} catch (error) {
  console.log('Synchronisation à vérifier avant de modifier le site. ' +
    (error.stderr || error.message).trim().slice(-500));
  process.exitCode = 1;
}
