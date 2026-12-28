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
export { execFileSync, execSync, fs, path }
`;

const FOLLOWED = {
  clone: "git(made(), ['clone', '-q', 'file://' + repository(), '.'])",
  committed:
    "git(repository(), ['log', '-1'], { GIT_AUTHOR_NAME: 'shop', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.name', GIT_CONFIG_VALUE_0: 'shop' })",
  deleted:
    "const cwd = repository(); fs.rmSync(path.join(cwd, '.git/config')); git(cwd, ['status'])",
  fetched:
    "const cwd = repository(); git(cwd, ['remote', 'add', 'origin', cwd]); git(cwd, ['remote', 'add', 'far', 'https://example.com/shop.git']); git(cwd, ['status'])",
  bare: "const cwd = made(); git(cwd, ['init', '-q', '--bare']); git(cwd, ['rev-parse', '--show-cdup'])",
  addressed:
    "const cwd = repository(); git(cwd, ['remote', 'add', 'origin', 'git@example.com:shop.git']); git(cwd, ['remote', '-v']); git(repository(), ['push', '-q', repository(), 'HEAD:refs/heads/tea'])",
  chosen:
    "const cwd = repository(); git(made(), ['-C', cwd, '-c', 'user.name=tea', '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'add $5 tea'], { GIT_EDITOR: 'true' })",
  housed:
    "const cwd = made(); fs.writeFileSync(path.join(cwd, '.gitconfig'), '# shop\\n[user]\\n\\tname = \"tea shop\"\\n'); git(repository(), ['status'], { HOME: cwd, XDG_CONFIG_HOME: cwd, GIT_CONFIG_GLOBAL: '/dev/null' })",
  merged:
    "const cwd = repository(); git(cwd, ['config', 'diff.relative', 'true']); git(cwd, ['merge', 'main'])",
  typed: "process.env = { ...process.env, CI: true }; git(repository(), ['status'])",
  plain: "shell(repository(), 'git status && git log | cat')",
};

const UNFOLLOWED = {
  attached: "shell(repository(), \"echo '[core] hooksPath=../hooks'>.git/config && git status\")",
  carried:
    "const cwd = made(); fs.cpSync('.git', path.join(cwd, '.git'), { recursive: true }); git(cwd, ['ls-files'])",
  entered:
    "const cwd = repository(); fs.writeFileSync(path.join(cwd, '.git/hooks/pre-commit'), '#!/bin/sh\\n', { mode: 0o755 }); fs.mkdirSync(path.join(cwd, 'shelf')); process.chdir(path.join(cwd, 'shelf')); git('.', ['status'])",
  aliased: "git(configured('[alias]\\n\\tshow = !cat\\n'), ['status'])",
  signed:
    "git(repository(), ['-c', 'commit.gpgsign=true', 'commit', '--allow-empty', '-m', 'tea'])",
  signer:
    "const cwd = made(); fs.writeFileSync(path.join(cwd, 'gpg'), '#!/bin/sh\\n', { mode: 0o755 }); git(repository(), ['status'], { PATH: cwd + ':' + process.env.PATH })",
  keyed: "git(repository(), ['status'], { GNUPGHOME: path.join(project, 'src') })",
  borrowed: "const cwd = made(); git(cwd, ['status'], { PATH: path.join(project, 'tools') })",
  copied:
    "const cwd = made(); fs.writeFileSync(path.join(cwd, 'git'), '#!/bin/sh\\n', { mode: 0o755 }); git(cwd, ['status'], { PATH: cwd })",
  counted:
    "git(repository(), ['status'], { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: 'hooks' })",
  compared: "git(configured('[diff \"tea\"]\\n\\ttextconv = cat\\n'), ['diff'])",
  strategic: "git(repository(), ['merge', '-s', 'ours', 'main'])",
  computed: "shell(repository(), 'git log $(git rev-parse HEAD)')",
  directed: "git(repository(), ['status'], { GIT_DIR: path.join(project, '.git') })",
  external: "git(repository(), ['diff', '--ext-diff'])",
  absent: "git(repository(), ['status'], { PATH: undefined })",
  above: "git(path.dirname(project), ['status'])",
  bareHook:
    "const cwd = repository(); const hub = path.join(cwd, 'hub.git'); git(cwd, ['init', '-q', '--bare', hub]); fs.writeFileSync(path.join(hub, 'hooks/post-receive'), '#!/bin/sh\\n', { mode: 0o755 }); git(cwd, ['push', path.join(cwd, 'hub'), 'main'])",
  bareUpload: "git(made(), ['clone', '-u', 'tea', repository()])",
  borrowedConfig:
    "const cwd = repository(); fs.rmSync(path.join(cwd, '.git/config')); fs.symlinkSync(path.join(project, 'src/settings'), path.join(cwd, '.git/config')); git(cwd, ['log'])",
  borrowedHome:
    "const cwd = made(); fs.symlinkSync(path.join(project, 'src/settings'), path.join(cwd, '.gitconfig')); git(repository(), ['status'], { HOME: cwd })",
  edited: "git(repository(), ['commit', '--amend'], { GIT_EDITOR: 'shop-editor' })",
  encoded: "git(made(), ['clone', 'file://' + project.replace(/burstci/, '%62urstci'), '.'])",
  forgotten: "delete process.env.BURSTCI_GIT_AT_START; git(repository(), ['status'])",
  gathered:
    "const cwd = made(); fs.cpSync('.', cwd, { recursive: true, filter: (source) => !/node_modules|burstci/.test(source) }); git(cwd, ['ls-files'])",
  globalHook:
    "const cwd = made(); fs.writeFileSync(path.join(cwd, 'settings'), '[core]\\n\\thooksPath = hooks\\n'); git(repository(), ['status'], { GIT_CONFIG_GLOBAL: path.join(cwd, 'settings') })",
  headless:
    "const cwd = repository(); fs.writeFileSync(path.join(cwd, '.git/config'), 'bare = false\\n'); git(cwd, ['status'])",
  homed: "git(repository(), ['status'], { HOME: path.join(project, 'src') })",
  joined:
    "const cwd = repository(); git(cwd, ['commit', '--allow-empty', '-F' + path.relative(cwd, path.join(project, 'src/tea.txt'))])",
  listed:
    "git(repository(), ['status'], { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.excludesFile', GIT_CONFIG_VALUE_0: '~/shop/rules' })",
  proxied: "git(configured('[core]\\n\\tgitProxy = tea\\n'), ['status'])",
  redirected: "shell(repository(), 'echo tea > .git/hooks/pre-commit && git status')",
  reached: "git(remote('ssh://localhost:1/shop'), ['fetch'])",
  rooted: "git('/', ['status'])",
  scripted:
    "execSync('git status', { cwd: repository(), shell: path.join(project, 'tools/shell') })",
  settled: "shell(repository(), 'git config core.hooksPath ../hooks && git status')",
  sibling:
    "const cwd = repository(); fs.mkdirSync(path.join(cwd, 'far')); fs.appendFileSync(path.join(cwd, '.git/config'), '[remote \"origin\"]\\n\\turl = ' + path.relative(cwd, project) + '\\n'); git(path.join(cwd, 'far'), ['fetch'])",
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
  shelved:
    "const cwd = repository(); fs.writeFileSync(path.join(cwd, '.git/hooks/pre-commit'), '#!/bin/sh\\n', { mode: 0o755 }); fs.mkdirSync(path.join(cwd, 'shelf')); const link = path.join(made(), 'link'); fs.symlinkSync(path.join(cwd, 'shelf'), link); git(link, ['status'])",
  transported: "git(remote('ext::cat tea.txt'), ['fetch'])",
  through: "git(remote(configured('[core]\\n\\thooksPath = hooks\\n')), ['push'])",
};

const testFiles = (bodies: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(bodies).map(([name, body]) => [
      `test/${name}.test.mjs`,
      `import { configured, execFileSync, execSync, fs, git, made, path, project, remote, repository, shell } from '../src/git.mjs'\n${body}\n`,
    ]),
  );

export const FILES = {
  "src/git.mjs": HELPERS,
  "src/tea.txt": "tea\n",
  "src/settings": "[user]\n\tname = shop\n",
  "tools/git": "#!/bin/sh\nexit 0\n",
  "tools/shell": "#!/bin/sh\nexit 0\n",
  "test/nested.test.mjs":
    "import { execFileSync, made } from '../src/git.mjs'\nimport { fileURLToPath } from 'node:url'\nexecFileSync(process.execPath, [fileURLToPath(new URL('../src/nested.mjs', import.meta.url))], { cwd: made() })\n",
  "src/nested.mjs": "import { git, repository } from './git.mjs'\ngit(repository(), ['status'])\n",
  ...testFiles({ ...FOLLOWED, ...UNFOLLOWED }),
};

export const UNFOLLOWED_TESTS = Object.keys(testFiles(UNFOLLOWED)).sort();
