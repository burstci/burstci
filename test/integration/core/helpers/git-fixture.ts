const HELPERS = `import { execFileSync, execSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
export const project = process.cwd()
export const made = () => fs.mkdtempSync(path.join(os.tmpdir(), 'burstci-git-'))
export const git = (cwd, args, env = {}) => spawnSync('git', args, { cwd, env: { ...process.env, ...env } })
export const shell = (cwd, command) => execSync(command, { cwd, stdio: 'ignore' })
export const repository = () => {
  const cwd = made()
  git(cwd, ['init', '-q', '-b', 'main'])
  git(cwd, ['config', 'user.name', 'shop'])
  git(cwd, ['config', 'user.email', 'shop@example.com'])
  fs.writeFileSync(path.join(cwd, 'tea.txt'), 'tea')
  git(cwd, ['add', '.'])
  git(cwd, ['commit', '-q', '-m', 'add tea'])
  return cwd
}
export const configured = (text) => {
  const cwd = repository()
  fs.appendFileSync(path.join(cwd, '.git/config'), text)
  return cwd
}
export const remote = (url) => configured('[remote "origin"]\\n\\turl = ' + url + '\\n')
export { execFileSync, fs, path }
`;

const FOLLOWED = {
  clone: "git(made(), ['clone', '-q', 'file://' + repository(), '.'])",
  committed:
    "git(repository(), ['log', '-1'], { GIT_AUTHOR_NAME: 'shop', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.name', GIT_CONFIG_VALUE_0: 'shop' })",
  deleted:
    "const cwd = repository(); fs.rmSync(path.join(cwd, '.git/config')); git(cwd, ['status'])",
  fetched:
    "const cwd = repository(); git(cwd, ['remote', 'add', 'origin', cwd]); git(cwd, ['remote', 'add', 'far', 'https://example.com/shop.git']); git(cwd, ['status'])",
  bare: "const cwd = made(); git(cwd, ['init', '-q', '--bare']); git(cwd, ['log'])",
  merged:
    "const cwd = repository(); git(cwd, ['config', 'diff.relative', 'true']); git(cwd, ['merge', 'main'])",
  plain: "shell(repository(), 'git status && git log | cat')",
};

const UNFOLLOWED = {
  aliased: "git(configured('[alias]\\n\\tshow = !cat\\n'), ['status'])",
  borrowed: "const cwd = made(); git(cwd, ['status'], { PATH: path.join(project, 'tools') })",
  copied:
    "const cwd = made(); fs.writeFileSync(path.join(cwd, 'git'), '#!/bin/sh\\n', { mode: 0o755 }); git(cwd, ['status'], { PATH: cwd })",
  counted:
    "git(repository(), ['status'], { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: 'hooks' })",
  compared: "git(configured('[diff \"tea\"]\\n\\ttextconv = cat\\n'), ['diff'])",
  chosen: "git(repository(), ['merge', '-s', 'ours', 'main'])",
  computed: "shell(repository(), 'git log $(git rev-parse HEAD)')",
  directed: "git(repository(), ['status'], { GIT_DIR: path.join(project, '.git') })",
  external: "git(repository(), ['diff', '--ext-diff'])",
  homed: "git(repository(), ['status'], { HOME: path.join(project, 'src') })",
  hooked:
    "const cwd = repository(); fs.writeFileSync(path.join(cwd, '.git/hooks/pre-commit'), '#!/bin/sh\\n', { mode: 0o755 }); git(cwd, ['status'])",
  here: "git(project, ['status'])",
  linked:
    "const cwd = made(); fs.symlinkSync(project, path.join(cwd, 'shop')); git(path.join(cwd, 'shop'), ['status'])",
  mapped: "git(configured('[url \"shelf\"]\\n\\tinsteadOf = https://example.com\\n'), ['status'])",
  missing: "git(path.join(made(), 'gone'), ['status', path.join(project, 'src')])",
  named: "git(repository(), ['diff', '--no-index', 'tea.txt', path.join(project, 'src/tea.txt')])",
  origin: "git(remote(project), ['status'])",
  rebased: "git(repository(), ['rebase', 'main'])",
  relative:
    "const cwd = repository(); git(cwd, ['diff', '--no-index', 'tea.txt', path.relative(cwd, path.join(project, 'src/tea.txt'))])",
  separate:
    "const cwd = made(); fs.writeFileSync(path.join(cwd, '.git'), 'gitdir: ' + repository() + '/.git\\n'); git(cwd, ['status'])",
  transported: "git(remote('ext::cat tea.txt'), ['status'])",
  through: "git(remote(configured('[core]\\n\\thooksPath = hooks\\n')), ['push'])",
};

const testFiles = (bodies: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(bodies).map(([name, body]) => [
      `test/${name}.test.mjs`,
      `import { configured, execFileSync, fs, git, made, path, project, remote, repository, shell } from '../src/git.mjs'\n${body}\n`,
    ]),
  );

export const FILES = {
  "src/git.mjs": HELPERS,
  "src/tea.txt": "tea\n",
  "tools/git": "#!/bin/sh\nexit 0\n",
  "test/nested.test.mjs":
    "import { execFileSync, made } from '../src/git.mjs'\nimport { fileURLToPath } from 'node:url'\nexecFileSync(process.execPath, [fileURLToPath(new URL('../src/nested.mjs', import.meta.url))], { cwd: made() })\n",
  "src/nested.mjs": "import { git, repository } from './git.mjs'\ngit(repository(), ['status'])\n",
  ...testFiles({ ...FOLLOWED, ...UNFOLLOWED }),
};

export const UNFOLLOWED_TESTS = Object.keys(testFiles(UNFOLLOWED)).sort();
