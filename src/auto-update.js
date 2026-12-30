import { execFileSync, spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { lstatSync, readFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import atomic from 'write-file-atomic';
import { safePath } from './files.js';
import { homeId, pipe } from './lock.js';

const filename = 'skill-installer-updater.exe';
const bundled = new URL('../bin/' + filename, import.meta.url);

// Windows can hold the image briefly after the control pipe closes.
async function changeImage(write) {
  for (let i = 0; ; i++) {
    try {
      return write();
    } catch (error) {
      if (i >= 20 || !['EBUSY', 'EACCES', 'EPERM'].includes(error.code))
        throw error;
      await delay(100);
    }
  }
}

function registration(name, value, action = 'read') {
  const script = `
    $ErrorActionPreference='Stop'
    $key=[Microsoft.Win32.Registry]::CurrentUser
    $path='Software\\Microsoft\\Windows\\CurrentVersion\\Run'
    $entry=$key.OpenSubKey($path)
    $current=if($entry){$entry.GetValue($env:SI_NAME);$entry.Close()}
    if($null -ne $current -and $current -ne $env:SI_VALUE){throw 'Conflicting Windows startup entry'}
    if($env:SI_ACTION -eq 'add'){$key.CreateSubKey($path).SetValue($env:SI_NAME,$env:SI_VALUE)}
    if($env:SI_ACTION -eq 'remove'){$key.OpenSubKey($path,$true).DeleteValue($env:SI_NAME,$false)}
    $current -eq $env:SI_VALUE
`;
  return (
    execFileSync(
      join(
        process.env.SystemRoot,
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe',
      ),
      ['-NoProfile', '-NonInteractive', '-Command', script],
      {
        windowsHide: true,
        encoding: 'utf8',
        env: {
          ...process.env,
          SI_NAME: name,
          SI_VALUE: value,
          SI_ACTION: action,
        },
      },
    ).trim() === 'True'
  );
}

export function signal(id, message = '?') {
  return new Promise((resolve, reject) => {
    const client = createConnection(pipe('updater-' + id));
    client.setTimeout(1500, () =>
      client.destroy(Error('Updater did not respond.')),
    );
    client.once('connect', () => client.write(message));
    client.once('data', (data) => {
      client.destroy();
      if (data.toString() !== 'OK')
        reject(Error('Unexpected updater response.'));
      else resolve(true);
    });
    client.once('error', (e) =>
      e.code === 'ENOENT' || e.code === 'ECONNREFUSED'
        ? resolve(false)
        : reject(e),
    );
    client.once('close', () => resolve(false));
  });
}

export async function autoUpdate(root, mode, registry = registration) {
  const home = dirname(root),
    id = homeId(root),
    exe = safePath(home, filename);
  const name = 'Skill Installer ' + id;
  const value = '"' + exe + '" ' + id;
  const enabled = registry(name, value);
  const running = await signal(id);
  const temp = process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'Temp')
    : tmpdir();
  const log = join(temp, 'skill-installer', id, 'auto-update.log');
  if (mode === true) {
    console.log(
      'Autostart: ' +
        (enabled ? 'registered' : 'not registered') +
        '\nUpdater: ' +
        (running ? 'running' : 'stopped') +
        '\nInterval: 12 hours\nLog: ' +
        log,
    );
    return;
  }
  const exists = lstatSync(exe, { throwIfNoEntry: false });
  const bytes =
    mode === 'true' || (exists && !enabled) ? readFileSync(bundled) : null;
  const matches = exists && bytes && readFileSync(exe).equals(bytes);
  if (exists && !enabled && !matches)
    throw Error('Unmanaged updater file: ' + exe);
  if (running && (mode === 'false' || !matches)) {
    await signal(id, 'Q');
    for (let i = 0; i < 50 && (await signal(id)); i++) await delay(100);
    if (await signal(id))
      throw Error('Updater is still stopping. Try again shortly.');
  }
  if (mode === 'false') {
    if (enabled) registry(name, value, 'remove');
    if (exists) await changeImage(() => unlinkSync(exe));
    console.log('Automatic skill updates disabled.');
    return;
  }
  if (value.length > 260)
    throw Error('Windows startup command exceeds 260 characters.');
  mkdirSync(home, { recursive: true });
  if (!matches) await changeImage(() => atomic.sync(exe, bytes));
  if (!enabled) registry(name, value, 'add');
  if (!running || !matches) {
    const child = spawn(exe, [id], {
      cwd: home,
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
    });
    let failure;
    child.once('error', (e) => {
      failure = e;
    });
    child.unref();
    for (let i = 0; i < 60; i++) {
      if (failure) throw failure;
      if (await signal(id)) break;
      await delay(50);
    }
    if (!(await signal(id)))
      throw Error('Autostart registered, but updater did not start.');
  }
  console.log(
    'Automatic skill updates enabled. Interval: 12 hours.\nLog: ' + log,
  );
}
