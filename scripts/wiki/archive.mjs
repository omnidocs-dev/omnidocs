import { mkdirSync, cpSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
const root = resolve('dist/wiki');
const { edition } = JSON.parse(readFileSync(root + '/book.json', 'utf8'));
if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(edition)) throw Error('Invalid edition');
const dest = resolve('wiki/editions', edition);
if (existsSync(dest))
  throw Error('This edition is already frozen. Bump the package version before archiving again.');
mkdirSync(dest, { recursive: true });
for (const file of ['book.json', 'images'])
  cpSync(root + '/' + file, dest + '/' + file, { recursive: true, errorOnExist: true, force: false });
console.log('Frozen ' + edition + '. Add the edition directory to Git with the release.');
