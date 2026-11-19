import { readdir, readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const directory = new URL('../dist/assets/', import.meta.url);
const names = await readdir(directory);
for (const name of names) {
  if (!['.js', '.css'].includes(extname(name))) continue;
  const input = await readFile(new URL(name, directory));
  const variants = [
    ['br', brotliCompressSync(input, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } })],
    ['gz', gzipSync(input, { level: 9 })],
  ];
  for (const [extension, data] of variants) {
    if (data.length < input.length) await writeFile(new URL(name + '.' + extension, directory), data);
  }
}
