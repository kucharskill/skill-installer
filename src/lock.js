import { createServer } from 'node:net';
import { once } from 'node:events';
import { dirname } from 'node:path';
import { pathKey } from './home.js';
import { hash } from './files.js';

export const homeId = (root) => hash(pathKey(dirname(root))).slice(0, 32);
export const pipe = (name) => '\\\\.\\pipe\\skill-installer-' + name;

export async function lock(root) {
  const id = homeId(root);
  const server = createServer((socket) => socket.destroy());
  try {
    if (process.platform === 'win32') server.listen(pipe(id));
    else if (process.platform === 'linux')
      server.listen('\0skill-installer-' + id);
    else server.listen('/tmp/skill-installer-' + id + '.sock');
    await once(server, 'listening');
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    throw Error(
      'Skill Installer is currently busy with another operation. Please try again shortly.',
    );
  }
  return () => server.close();
}
