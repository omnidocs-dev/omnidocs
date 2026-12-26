import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
const { edition } = JSON.parse(readFileSync('dist/wiki/book.json', 'utf8'));
if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(edition)) throw Error('Invalid edition');
const dest = resolve('output/handbook');
mkdirSync(dest, { recursive: true });
const name = 'OmniDocs-Handbook-' + edition + '.zip';
const paths = readdirSync('dist/wiki', { recursive: true, withFileTypes: true })
  .filter((p) => p.isFile())
  .map((p) => resolve(p.parentPath, p.name).slice(resolve('dist/wiki').length + 1));
const archive = execFileSync('zip', ['-q', '-X', '-', ...paths], {
  cwd: 'dist/wiki',
  maxBuffer: 80 * 1024 * 1024,
});
writeFileSync(dest + '/' + name, archive);
writeFileSync(
  dest + '/' + name + '.sha256',
  createHash('sha256').update(archive).digest('hex') + '  ' + name + '\n'
);
console.log(dest + '/' + name);
