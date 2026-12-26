import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
  existsSync,
  readdirSync,
} from 'node:fs';
import { compileGuide } from './control-guide.mjs';
import { audit } from './quality.mjs';
import { concept } from './concepts.mjs';
import { build } from 'vite';
import { resolve, basename } from 'node:path';
import { createHash } from 'node:crypto';
const read = (p) => readFileSync(p, 'utf8');
const edition = JSON.parse(read('package.json')).version;
const catalog = JSON.parse(read('wiki/catalog.json'));
const guide = compileGuide(
  read('wiki/control-guide.txt'),
  JSON.parse(read('wiki/control-sites.json')),
  JSON.parse(read('output/wiki-audit/controls.json')),
  JSON.parse(read('output/wiki-audit/sites.json')),
  catalog
);
const out = 'dist/wiki';
const diagrams = new Set();
const assets = new Set();
function image(name) {
  if (!/^[a-z0-9-]+\.(png|webp|svg)$/.test(name)) throw Error('Invalid image ' + name);
  if (name.endsWith('.svg')) {
    diagrams.add(name);
    return;
  }
  const path = ['wiki/images/', 'docs/images/'].map((p) => p + name).find(existsSync);
  if (!path) throw Error('Missing image ' + name);
  assets.add(path);
}
const sections = ['Learning path', 'How-to guides', 'Feature reference', 'Administration', 'Release notes'];
catalog.sort((a, b) => sections.indexOf(a[4]) - sections.indexOf(b[4]));
const articles = catalog.map(([id, title, file, picture, group, level], i) => {
  if (!/^[a-z][a-z0-9-]+$/.test(id) || id.startsWith('team-') || !sections.includes(group))
    throw Error('Invalid public article ' + id);
  if (!/^(lessons|\.\.\/docs)\/[a-zA-Z0-9-]+$/.test(file)) throw Error('Invalid article path ' + file);
  let text = read('wiki/' + file + '.md');
  if (id === 'import')
    text = text
      .replace(/## Inspection status[\s\S]*?## Primary documentation/, '## Primary documentation')
      .replace(/The supplied folder.*\n/, '');
  if (!text.startsWith('# ') || !text.trim()) throw Error('Missing article title ' + id);
  text = text.replace(
    /\]\(([^)]+\.md)\)/g,
    (_, name) => '](#' + (catalog.find((row) => basename(row[2]) + '.md' === name)?.[0] ?? 'missing') + ')'
  );
  if (picture) {
    image(picture);
    if (!text.includes('!['))
      text = text.replace('\n', '\n\n![' + title + ' in OmniDocs](' + picture + ')\n');
  }
  const guideText = guide.append(id);
  const bodyLength = text.length;
  text += guideText;
  for (const [, name] of text.matchAll(/!\[[^\]]+\]\(([^)]+)\)/g)) image(name);
  for (const [, link] of text.matchAll(/\]\(#([^)]+)\)/g))
    if (!catalog.some((row) => row[0] === link)) throw Error('Broken link ' + link);
  const hash = createHash('sha256').update(text).digest('hex');
  return {
    id,
    title,
    source: file.replace('../docs/', 'docs/'),
    text,
    picture,
    group,
    level,
    hash,
    ...(guideText ? { bodyLength, controlCount: guide.evidence.filter((e) => e.article === id).length } : {}),
  };
});
if (new Set(articles.map((a) => a.id)).size !== articles.length) throw Error('Duplicate article ID');
const root = 'wiki/editions';
const versions = (existsSync(root) ? readdirSync(root) : [])
  .filter((v) => /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(v) && v !== edition)
  .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
const archives = versions.map((v) => {
  const data = JSON.parse(read(root + '/' + v + '/book.json'));
  if (data.edition !== v) throw Error('Mismatched handbook archive ' + v);
  return data;
});
for (const a of articles) {
  const previous = archives[0]?.articles.find((b) => b.id === a.id);
  if (!previous) a.badge = 'New';
  else if (a.hash !== previous.hash) a.badge = 'Updated';
}
const book = {
  edition,
  articles,
  stats: audit(articles, guide.evidence),
  date: process.env.WIKI_DATE || new Date().toISOString().slice(0, 10),
  versions,
  archives,
};
await build({
  configFile: false,
  define: { 'process.env.NODE_ENV': '"production"', __BOOK__: JSON.stringify(book) },
  esbuild: { jsx: 'automatic' },
  build: {
    lib: {
      entry: resolve('src/wiki/Site.tsx'),
      name: 'OmniDocsHandbook',
      formats: ['iife'],
      fileName: () => 'site.js',
      cssFileName: 'site',
    },
    outDir: out,
    emptyOutDir: true,
  },
});
mkdirSync(out + '/images', { recursive: true });
for (const name of diagrams) writeFileSync(out + '/images/' + name, concept(name.slice(0, -4)));
for (const path of assets) copyFileSync(path, out + '/images/' + basename(path));
for (const path of ['src/assets/brand/omnidocs-mark.svg', 'src/assets/fonts/OFL.txt', 'wiki/index.html'])
  copyFileSync(path, out + '/' + basename(path));
for (const v of versions)
  cpSync(root + '/' + v + '/images', out + '/editions/' + v + '/images', { recursive: true });
writeFileSync(out + '/book.json', JSON.stringify({ ...book, archives: undefined }));
console.log(
  articles.length +
    ' articles, ' +
    (assets.size + diagrams.size) +
    ' images. Missing illustrations: ' +
    articles
      .filter((a) => !a.picture)
      .map((a) => a.id)
      .join(', ')
);
{
  await build({
    configFile: false,
    define: { 'process.env.NODE_ENV': '"production"' },
    esbuild: { jsx: 'automatic' },
    build: {
      lib: {
        entry: resolve('src/wiki/Lab.tsx'),
        name: 'OrbitPractice',
        formats: ['iife'],
        fileName: () => 'lab.js',
        cssFileName: 'lab',
      },
      outDir: out,
      emptyOutDir: false,
    },
  });
  copyFileSync('wiki/practice.html', out + '/practice.html');
}
