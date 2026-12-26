import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import './inventory.mjs';
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const sources = read('output/wiki-audit/files.json').filter((p) => p.endsWith('.tsx'));
const inventory = read('output/wiki-audit/controls.json');
const baseline = 'wiki/visual-baseline.json';
const known = existsSync(baseline) ? read(baseline) : {};
const snapshot = Object.fromEntries(sources.map((p) => [p, hash(p)]));
const changed = sources.filter((p) => known[p] !== snapshot[p]);
if (process.argv.includes('--record-baseline'))
  writeFileSync(baseline, JSON.stringify(snapshot, null, 2) + '\n');
export function audit(articles, evidence) {
  const texts = articles.map((a) => [a.id, a.text.toLowerCase().replace(/[*_`]/g, '')]);
  const controls = inventory.map(([file, line, kind, label], i) => {
    const entry = evidence[i];
    const text = articles.find((a) => a.id === entry.article).text;
    const section = text.split('\n## ' + entry.heading + '\n')[1]?.split('\n## ')[0];
    if (
      !section?.includes('| ' + entry.control + ' | ' + entry.action + ' |') ||
      !text.includes('](' + entry.image + ')')
    )
      throw Error('Missing guide evidence ' + file + ':' + line);
    const explicit = !label.startsWith('[');
    const mentions = explicit
      ? texts
          .filter(([, text]) => text.includes(label.toLowerCase().replaceAll('&amp;', '&')))
          .map(([id]) => id)
      : [];
    return {
      file,
      line,
      kind,
      label,
      ...entry,
      mentions,
      status: !explicit ? 'Check in context' : mentions.length ? 'Mention found' : 'Check missing label',
    };
  });
  const stats = {
    total: controls.length,
    documented: controls.filter((c) => c.action && c.role && c.image).length,
    files: new Set(controls.map((c) => c.file)).size,
    sections: new Set(controls.map((c) => c.article + '/' + c.heading)).size,
    rows: new Set(controls.map((c) => JSON.stringify([c.article, c.heading, c.control, c.action]))).size,
    contextual: controls.filter((c) => c.status === 'Check in context').length,
    unmatched: controls.filter((c) => c.status === 'Check missing label').length,
    changed: changed.length,
  };
  const lines = [
    '# Handbook coverage',
    '',
    stats.documented +
      ' of ' +
      stats.total +
      ' native control sites documented across ' +
      stats.files +
      ' files. ' +
      stats.rows +
      ' instructions in ' +
      stats.sections +
      ' sections. Browser interaction coverage is measured separately.',
    '',
    'Caption matching is a separate diagnostic. Each link points to a role and instructions. Illustrations may show the whole workspace.',
    '',
    '## Interface files changed since the recorded inventory',
    '',
    ...changed.map((p) => '- ' + p),
    '',
    '## Source to handbook',
    '',
    '| Source | Control | Caption | Guide | Text diagnostic |',
    '|---|---|---|---|---|',
    ...controls.map(
      (c) =>
        '| ' +
        c.file +
        ':' +
        c.line +
        ':' +
        c.column +
        ' | ' +
        c.kind +
        ' | ' +
        c.label.replaceAll('|', '\\|') +
        ' | ' +
        '[' +
        c.control +
        '](../../dist/wiki/index.html#' +
        c.article +
        '/' +
        encodeURIComponent(c.heading) +
        ') | ' +
        (c.mentions.join(', ') || c.status) +
        ' |'
    ),
  ];
  writeFileSync('output/wiki-audit/coverage.md', lines.join('\n') + '\n');
  writeFileSync('output/wiki-audit/coverage.json', JSON.stringify({ stats, changed, controls }, null, 1));
  console.log('Handbook audit', stats);
  return stats;
}
