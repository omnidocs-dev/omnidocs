import { basename } from 'node:path';
import assert from 'node:assert/strict';

export function compileGuide(source, baseline, inventory, sites, catalog) {
  const files = new Map(),
    sections = new Map(),
    evidence = [];
  const signatures = {};
  inventory.forEach(([file], i) => {
    const stem = basename(file, '.tsx');
    if (!files.has(stem)) files.set(stem, []);
    files.get(stem).push(i);
    (signatures[file] ??= []).push(sites[i].signature);
  });
  assert.deepEqual(
    signatures,
    baseline,
    'Control sites changed. Review mappings in wiki/control-guide.txt and update the reviewed signatures.'
  );
  let ids, article, section;
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('@')) {
      const [stem, id] = line.slice(1).split(' ');
      ids = files.get(stem);
      article = catalog.find((a) => a[0] === id);
      assert(ids && article, line);
      section = null;
    } else if (line.startsWith('#')) {
      const [role, title] = line.slice(1).split(' / ');
      assert(role && title && article, line);
      const [id, , , image] = article;
      if (!sections.has(id)) sections.set(id, []);
      section = { id, role, title, image, rows: [] };
      sections.get(id).push(section);
    } else if (line.startsWith('!')) {
      const [image, ...alt] = line.slice(1).split(' ');
      assert(section && alt.length && !section.alt && !section.rows.length, line);
      Object.assign(section, { image, alt: alt.join(' ') });
    } else {
      const match = /^(\d+)(?:-(\d+))? ([^|]+) \| ([^|]+)$/.exec(line);
      assert(section && match && section.image, line);
      const [, start, end = start, control, action] = match;
      assert(+start > 0 && +end >= +start && +end <= ids.length && action.length > 12, line);
      const row = { control, action };
      section.rows.push(row);
      for (let n = +start; n <= +end; n++) {
        const i = ids[n - 1];
        assert(!evidence[i], 'Duplicate mapping ' + line);
        evidence[i] = {
          ...row,
          article: section.id,
          heading: section.title,
          role: section.role,
          image: section.image,
          signature: sites[i].signature,
          column: sites[i].column,
        };
      }
    }
  }
  inventory.forEach(([file, line], i) => assert(evidence[i], 'Unmapped ' + file + ':' + line));
  for (const group of sections.values())
    for (const s of group) {
      assert(s.rows.length && group.filter((x) => x.title === s.title).length === 1, s.title);
    }
  return {
    evidence,
    append(id) {
      return (sections.get(id) || [])
        .map(
          (s) =>
            '\n\n## ' +
            s.title +
            '\n\n*' +
            s.role +
            '*\n\n' +
            (s.alt ? '![' + s.alt + '](' + s.image + ')\n\n' : '') +
            '| Control | Action and result |\n| --- | --- |\n' +
            s.rows.map((r) => '| ' + r.control + ' | ' + r.action + ' |').join('\n') +
            '\n'
        )
        .join('');
    },
  };
}
