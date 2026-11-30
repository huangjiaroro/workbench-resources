import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { test } from 'node:test';

test('GitHub browser login sends the device code to Workbench without using the clipboard', { skip: process.platform === 'win32' }, (t) => {
  const root = mkdtempSync(join(tmpdir(), 'github-authentication-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const wrapper = join(root, 'github.mjs');
  copyFileSync(new URL('../resources/extensions/plugins/github/scripts/github.mjs', import.meta.url), wrapper);
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin', 'gh'), `#!/bin/sh
if [ "$1" = api ]; then
  echo example-user
elif [ "$7" = --web ] && [ "$8" = --clipboard=false ]; then
  echo '! First copy your one-time code: ABCD-EFGH' >&2
else
  echo '! One-time code (ABCD-EFGH) copied to clipboard' >&2
fi
`, { mode: 0o700 });

  const result = spawnSync(process.execPath, [wrapper, 'auth-login', '--auth-directory', join(root, 'auth')], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split('\n').map((line) => JSON.parse(line)), [
    { state: 'pending', url: 'https://github.com/login/device', code: 'ABCD-EFGH' },
    { state: 'signed-in', login: 'example-user' },
  ]);
});

test('GitHub connection clones the selected repo, then fetches without changing the checked out branch', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'github-resource-development-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const remote = join(root, 'remote');
  const clone = join(root, 'clone');
  const config = join(root, 'credentials.json');
  writeFileSync(config, JSON.stringify({ token: 'local-test-token' }), { mode: 0o600 });
  const git = (cwd, ...args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git(root, 'init', '-b', 'main', remote);
  git(remote, 'config', 'user.name', 'Workbench Test');
  git(remote, 'config', 'user.email', 'test@example.invalid');
  writeFileSync(join(remote, 'README.md'), 'Original source\n');
  git(remote, 'add', 'README.md');
  git(remote, 'commit', '-m', 'Initial source');
  const wrapper = fileURLToPath(new URL('../resources/extensions/plugins/github/scripts/github.mjs', import.meta.url));
  const cli = (cwd, ...args) => spawnSync(process.execPath,
    [wrapper, '--connection', config, ...args, '--repo', 'test/resources'], {
      cwd,
      env: { ...process.env,
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: `url.${pathToFileURL(remote).href}.insteadOf`,
        GIT_CONFIG_VALUE_0: 'https://github.com/test/resources.git',
      },
      encoding: 'utf8',
    });
  assert.notEqual(cli(root, 'clone', '--directory', 'relative').status, 0);
  const cloned = cli(root, 'clone', '--directory', clone);
  assert.equal(cloned.status, 0, cloned.stderr);
  const head = git(clone, 'rev-parse', 'HEAD');
  assert.equal(head, git(remote, 'rev-parse', 'HEAD'));
  writeFileSync(join(remote, 'README.md'), 'New source\n');
  git(remote, 'commit', '-am', 'Update source');
  const fetched = cli(clone, 'fetch', '--branch', 'main');
  assert.equal(fetched.status, 0, fetched.stderr);
  assert.equal(git(clone, 'rev-parse', 'FETCH_HEAD'), git(remote, 'rev-parse', 'HEAD'));
  assert.equal(git(clone, 'rev-parse', 'HEAD'), head);
});
