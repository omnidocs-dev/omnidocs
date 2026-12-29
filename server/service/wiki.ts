import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { assistant } from './knowledge-integrations.ts';
import { fail, requireAccess, rateLimit, type User } from './security.ts';
import type { SQL } from './database.ts';

export const wikiSchema = [
  'CREATE TABLE IF NOT EXISTS wiki_revisions (scope TEXT NOT NULL, slug TEXT NOT NULL, revision INTEGER NOT NULL, stage TEXT NOT NULL, author TEXT NOT NULL, content TEXT NOT NULL, created BIGINT NOT NULL, PRIMARY KEY(scope,slug,revision))',
  'CREATE TABLE IF NOT EXISTS wiki_feedback (id TEXT PRIMARY KEY, scope TEXT NOT NULL, slug TEXT NOT NULL, edition TEXT NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL, created BIGINT NOT NULL, resolved INTEGER NOT NULL DEFAULT 0)',
  'CREATE INDEX IF NOT EXISTS wiki_feedback_scope ON wiki_feedback(scope,created)',
];
type Row = {
  scope: string;
  slug: string;
  revision: number;
  stage: string;
  author: string;
  content: string;
  created: number;
};
const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,80}$/);
const editor = (user: User) =>
  !!user.verified &&
  !!process.env.OMNIDOCS_WIKI_EDITORS?.split(',').some((s) => s.trim().toLowerCase() === user.email);
async function rights(sql: SQL, user: User, scope: string) {
  if (scope === 'official') return editor(user) ? 'owner' : 'viewer';
  z.string().uuid().parse(scope);
  const { role } = await requireAccess(sql, user, scope);
  const [org] = await sql.all('SELECT id FROM resources WHERE id=? AND kind=?', [scope, 'organization']);
  if (!org) fail(404, 'Organization unavailable.');
  return role;
}
function provider() {
  const mode = process.env.OMNIDOCS_WIKI_AI;
  if (mode !== 'local' && mode !== 'cloud') return;
  const ai = assistant('wiki');
  if (
    !ai ||
    (mode === 'local' &&
      !['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.OMNIDOCS_AI_URL!).hostname))
  )
    return;
  return { ...ai, mode };
}
export async function wikiRead(sql: SQL, user: User, scope: string) {
  const role = await rights(sql, user, scope),
    ai = provider();
  const rows = await sql.all<Row>(
    role === 'viewer'
      ? "SELECT * FROM wiki_revisions w WHERE scope=? AND stage='published' AND revision=(SELECT MAX(revision) FROM wiki_revisions r WHERE r.scope=w.scope AND r.slug=w.slug AND stage='published')"
      : 'SELECT * FROM wiki_revisions WHERE scope=? ORDER BY revision DESC',
    [scope]
  );
  const feedback =
    role === 'owner'
      ? await sql.all('SELECT * FROM wiki_feedback WHERE scope=? ORDER BY created DESC LIMIT 500', [scope])
      : [];
  return {
    body: { role, rows, feedback, ai: scope === 'official' && ai ? { mode: ai.mode, host: ai.host } : null },
  };
}
export async function wikiWrite(sql: SQL, user: User, scope: string, input: unknown) {
  const role = await rights(sql, user, scope);
  const data = z
    .discriminatedUnion('action', [
      z.object({
        action: z.literal('draft'),
        slug,
        base: z.number().int().nonnegative(),
        content: z.string().trim().min(1).max(90000),
      }),
      z.object({ action: z.literal('publish'), slug, base: z.number().int().positive() }),
      z.object({
        action: z.literal('feedback'),
        slug,
        edition: z.string().max(48),
        kind: z.enum([
          'view',
          'helpful',
          'unhelpful',
          'issue',
          'suggestion',
          'tutorial',
          'miss',
          'complete',
          'start',
        ]),
        detail: z.string().max(1600),
      }),
      z.object({ action: z.literal('resolve'), id: z.string().uuid() }),
    ])
    .parse(input);
  if (data.action === 'feedback') {
    await sql.run(
      'INSERT INTO wiki_feedback(id,scope,slug,edition,kind,detail,created) VALUES(?,?,?,?,?,?,?)',
      [randomUUID(), scope, data.slug, data.edition, data.kind, data.detail, Date.now()]
    );
    return { body: { ok: true } };
  }
  if (data.action === 'resolve') {
    if (role !== 'owner') fail(403, 'Owner access required.');
    await sql.run('UPDATE wiki_feedback SET resolved=1 WHERE scope=? AND id=?', [scope, data.id]);
    return { body: { ok: true } };
  }
  if (scope !== 'official' && data.slug.length > 75) fail(422, 'Use a shorter article ID.');
  if (role === 'viewer') fail(403, 'Editor access required.');
  const [last] = await sql.all<Row>(
    'SELECT * FROM wiki_revisions WHERE scope=? AND slug=? ORDER BY revision DESC LIMIT 1',
    [scope, data.slug]
  );
  if ((last?.revision ?? 0) !== data.base)
    fail(409, 'A newer revision exists. Copy your draft and reload before merging.');
  if (data.action === 'publish') {
    const [org] = await sql.all<{ owner_id: string }>('SELECT owner_id FROM resources WHERE id=?', [scope]);
    const reviewer = role === 'owner' || (role === 'editor' && last?.author === org?.owner_id);
    if (!reviewer || last?.stage !== 'draft' || last.author === user.id)
      fail(403, 'Ask an independent authorized reviewer to approve the latest draft.');
  }
  const stage = data.action === 'draft' ? 'draft' : scope === 'official' ? 'approved' : 'published';
  await sql.run(
    'INSERT INTO wiki_revisions(scope,slug,revision,stage,author,content,created) VALUES(?,?,?,?,?,?,?)',
    [
      scope,
      data.slug,
      data.base + 1,
      stage,
      user.id,
      data.action === 'draft' ? data.content : last.content,
      Date.now(),
    ]
  );
  return { body: { stage, revision: data.base + 1 } };
}
export async function wikiAsk(sql: SQL, user: User, input: unknown) {
  const ai = provider();
  if (!ai) fail(403, 'Documentation assistant disabled.');
  const { question, ids, mode, host, edition } = z
    .object({
      question: z.string().trim().min(1).max(600),
      ids: z.array(slug).min(1).max(3),
      mode: z.string(),
      host: z.string(),
      edition: z.string(),
    })
    .strict()
    .parse(input);
  if (mode !== ai.mode || host !== ai.host) fail(409, 'Provider changed. Reload the handbook.');
  await rateLimit(sql, 'wiki-ai:' + user.id, 8, 60000);
  // Never accept client-supplied excerpts or tenant content.
  const book: { edition: string; articles: { id: string; title: string; text: string }[] } = JSON.parse(
    await readFile(new URL('../../dist/wiki/book.json', import.meta.url), 'utf8')
  );
  if (edition !== book.edition) fail(409, 'Reload the installed edition.');
  const sources = ids.map((id) => {
    const item = book.articles.find((a) => a.id === id);
    if (!item) fail(404, 'No official source found.');
    return { kind: 'guide', url: '#' + id, name: item.title, detail: item.text.slice(0, 3500) };
  });
  const body = { answer: '', sources: ids };
  return {
    body,
    afterCommit: async () => {
      const answer = await ai.answer(question, sources);
      body.answer = sources.some((_, i) => answer.includes('[' + (i + 1) + ']'))
        ? answer
        : 'No supported answer found in these sources.';
    },
  };
}
