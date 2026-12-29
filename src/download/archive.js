import { mkdirSync, createWriteStream } from 'node:fs';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import yauzl from 'yauzl';
import * as tar from 'tar';
import { safePath } from '../files.js';
import { check } from '../metadata.js';

export async function unpack(data, dir) {
  let total = 0,
    count = 0;
  function accept(path, size) {
    return (
      ++count <= 30000 &&
      (total += size) <= 512 * 1024 * 1024 &&
      !path.startsWith('/') &&
      !/[\\:\0]/.test(path) &&
      !path.split('/').includes('..')
    );
  }
  if (data.toString('ascii', 0, 2) === 'PK') {
    const zip = await yauzl.fromBufferPromise(data, {
      lazyEntries: true,
      strictFileNames: true,
    });
    try {
      for await (const entry of zip.eachEntry()) {
        const name = entry.fileName;
        check(
          accept(name, entry.uncompressedSize) &&
            entry.externalFileAttributes >>> 28 !== 10,
          'Invalid ZIP entry: ' + name,
        );
        if (name.endsWith('/')) continue;
        const dest = safePath(dir, name);
        mkdirSync(dirname(dest), { recursive: true });
        await pipeline(
          await zip.openReadStreamPromise(entry),
          createWriteStream(dest, { flags: 'wx' }),
        );
      }
    } finally {
      zip.close();
    }
  } else {
    let rejected = false;
    await pipeline(
      Readable.from([data]),
      tar.x({
        cwd: dir,
        strict: true,
        filter: (path, e) => {
          if (
            !['Directory', 'File', 'OldFile'].includes(e.type) ||
            !accept(path, e.size)
          )
            rejected = true;
          return !rejected;
        },
      }),
    );
    check(!rejected, 'Unsafe or oversized tar archive');
  }
}
