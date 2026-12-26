import { createHash } from 'node:crypto';
import ts from 'typescript';
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
const sites = [],
  controls = [],
  routes = [],
  files = [];
for (const dir of ['src', 'shared', 'server']) {
  for (const file of readdirSync(dir, { recursive: true }).sort()) {
    if (!/\.tsx?$/.test(file) || file.startsWith('wiki/')) continue;
    const path = dir + '/' + file,
      source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
    files.push(path);
    function visit(n) {
      const line = source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1;
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
        const kind = n.tagName.getText(source);
        if (/^(button|input|textarea|select|a|option|summary|dialog)$/.test(kind)) {
          const props = n.attributes.properties;
          const attr = (key) => props.find((a) => a.name?.getText(source) === key)?.initializer;
          const caption = attr('aria-label') || attr('title') || attr('placeholder') || attr('name');
          const label =
            caption && ts.isStringLiteral(caption)
              ? caption.text
              : n.parent.children
                  ?.filter(ts.isJsxText)
                  .map((c) => c.text.trim())
                  .join(' ');
          const element = ts.isJsxOpeningElement(n) ? n.parent : n;
          const signature = createHash('sha256')
            .update(element.getText(source).replace(/\s+/g, ' '))
            .digest('hex')
            .slice(0, 20);
          const column = source.getLineAndCharacterOfPosition(n.getStart(source)).character + 1;
          sites.push({
            signature,
            column,
            description: element.getText(source).replace(/\s+/g, ' ').slice(0, 400),
          });
          controls.push([path, line, kind, label?.trim().replace(/\s+/g, ' ') || '[dynamic or contextual]']);
        }
      }
      if (ts.isCallExpression(n)) {
        const name = n.expression.getText(source).split('.').pop();
        const offset = name === 'route' ? 1 : 0;
        const arg = n.arguments[offset];
        if (
          /^(route|get|post|put|delete|patch)$/.test(name) &&
          arg &&
          ts.isStringLiteral(arg) &&
          /^\/(admin\/)?api\//.test(arg.text)
        )
          routes.push([
            path,
            line,
            offset ? n.arguments[0].getText(source).replaceAll("'", '') : name,
            arg.text,
          ]);
      }
      ts.forEachChild(n, visit);
    }
    visit(source);
  }
}
const dest = 'output/wiki-audit';
mkdirSync(dest, { recursive: true });
for (const [name, items] of Object.entries({ sites, controls, routes, files }))
  writeFileSync(dest + '/' + name + '.json', JSON.stringify(items, null, 1));
console.log({
  files: files.length,
  controls: controls.length,
  contextual: controls.filter((c) => c[3].startsWith('[')).length,
  routes: routes.length,
});
