import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const hideSecrets = (text) => text.replace(/(\/\/)[^/\s@]+@/g, '$1***@');

// What to do when a command fails.
const HINTS = {
  clone: 'Check cloneUrl, the network, and that this machine can access the repo.',
  fetch: 'Check the network, access to the repo, and that the commit/PR still exists.',
  'ls-remote': 'Check the network and access to the repo.',
  pull: 'Check the network and access to the repo.',
  checkout: 'Check that the base branch name matches GitHub.',
  commit: 'See the git output in the console.',
  push: 'Check push access and branch protection. Nothing changed on GitHub.',
};
const failure = (command, code) => new Error(`git ${command} failed (exit code ${code}). ${HINTS[command] ?? ''}`.trim());

// signal: aborting it kills the running command and refuses new ones.
export function createGit(cwd, log, signal) {
  // Never prompt for a password or open an editor: missing access fails right away instead of hanging.
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_EDITOR: 'true',
    GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? 'ssh -oBatchMode=yes',
    LC_ALL: 'C.UTF-8',
  };

  // Returns { code, lines }. visible: show the command and its output in the console.
  const exec = (args, visible, dir = cwd) => new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    if (visible) log('command', hideSecrets(`git ${args.map(quote).join(' ')}`));
    const child = spawn('git', args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'], signal });
    const lines = [];
    createInterface({ input: child.stdout }).on('line', (line) => {
      lines.push(line);
      if (visible) log('output', hideSecrets(line));
    });
    createInterface({ input: child.stderr }).on('line', (line) => {
      if (visible) log('output', hideSecrets(line));
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, lines }));
  });

  return {
    code: async (...args) => (await exec(args, true)).code,
    async run(...args) {
      const { code, lines } = await exec(args, true);
      if (code !== 0) throw failure(args[0], code);
      return lines;
    },
    async clone(url, target, parent) {
      const { code } = await exec(['clone', url, target], true, parent);
      if (code !== 0) throw failure('clone', code);
    },
    // Read-only commands that are not shown in the console.
    read: async (...args) => (await exec(args, false)).lines,
    check: async (...args) => (await exec(args, false)).code === 0,
  };
}

const quote = (arg) => (/^[\w@%+=:,.\/~^-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`);
