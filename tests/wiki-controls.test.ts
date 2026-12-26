import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const compiler = import(pathToFileURL('scripts/wiki/control-guide.mjs').href);
const source = '@Screen read\n#Readers / Reading\n1-2 Read | Open the document to see its title.';
async function compile(text: string, second = 'b') {
  const { compileGuide } = await compiler;
  return compileGuide(
    text,
    { 'src/Screen.tsx': ['a', 'b'] },
    [
      ['src/Screen.tsx', 3],
      ['src/Screen.tsx', 4],
    ],
    [{ signature: 'a' }, { signature: second }],
    [['read', 'Read', 'read', 'read.png']]
  );
}
test('An instruction can cover related controls with independent source evidence', async () => {
  const guide = await compile(source);
  assert.deepEqual(
    guide.evidence.map((e: { signature: string }) => e.signature),
    ['a', 'b']
  );
  assert.match(guide.append('read'), /## Reading/);
});
test('Reject incomplete, overlapping or stale control instructions', async () => {
  await assert.rejects(compile(source.replace('1-2', '1')), /Unmapped/);
  await assert.rejects(compile(source + '\n2 Read | Select the title to open it.'), /Duplicate/);
  await assert.rejects(compile(source, 'c'), /Control sites changed/);
  await assert.rejects(compile(source.replace('Screen read', 'Screen missing')), /Screen missing/);
});
