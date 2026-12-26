export type Article = {
  id: string;
  title: string;
  text: string;
  level: string;
  group: string;
  picture?: string;
  source?: string;
  bodyLength?: number;
  controlCount?: number;
  hash?: string;
  badge?: string;
};
export type Book = {
  stats?: {
    documented?: number;
    files?: number;
    total: number;
    contextual: number;
    unmatched: number;
    changed: number;
  };
  archives?: Book[];
  edition: string;
  date: string;
  articles: Article[];
};
export type Revision = { slug: string; stage: string; revision: number; content: string; author: string };
export type Feedback = {
  kind: string;
  detail: string;
  slug: string;
  id: string;
  resolved: number;
  edition: string;
};
export type State = {
  role: string;
  rows: Revision[];
  feedback: Feedback[];
  ai?: { host: string; mode: string };
};
export const words = (value: string) => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
function near(a: string, b: string) {
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  if (b.length > a.length) return near(b, a);
  let i = 0;
  while (i < b.length && a[i] === b[i]) i++;
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  );
}
const synonyms: Record<string, string> = {
  وضعیت: 'state',
  حالت: 'machine',
  شرط: 'guard',
  پرداخت: 'payment',
  نمودار: 'diagram',
  صفحه: 'page',
  جدول: 'table',
  دسترسی: 'access',
  ماشین: 'machine',
  وایرفریم: 'wireframe',
  دعوت: 'invite',
};
export function search(articles: Article[], query: string) {
  const tokens = words(query).filter(
    (t) =>
      ![
        'how',
        'do',
        'can',
        'i',
        'a',
        'an',
        'the',
        'what',
        'is',
        'to',
        'my',
        'in',
        'on',
        'and',
        'with',
        'please',
        'where',
      ].includes(t)
  );
  const keys = tokens
    .map((t) => (Object.hasOwn(synonyms, t) ? synonyms[t] : t))
    .filter((t) => !/[\u0600-\u06ff]/.test(t) || !tokens.some((k) => Object.hasOwn(synonyms, k)));
  if (!keys.length) return articles;
  return articles
    .map((a) => {
      const title = a.title.toLowerCase(),
        body = a.text.toLowerCase(),
        terms = new Set(words(body));
      const scores = keys.map((k) =>
        title.includes(k) ? 10 : body.includes(k) ? 4 : [...terms].some((w) => near(k, w)) ? 1 : 0
      );
      return { a, score: scores.every(Boolean) ? scores.reduce<number>((a, b) => a + b, 0) : 0 };
    })
    .filter((x) => x.score)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.a);
}
export function topics(text: string) {
  return text
    .replace(/^```[^\n]*\n[\s\S]*?^```/gm, '')
    .split('\n')
    .filter((l) => l.startsWith('## '))
    .map((l) => l.slice(3));
}
export function contextTopic(hash: string, title: string) {
  const route = hash.replace(/^#\/?/, '').split('/'),
    kind = route[4];
  if (route[2] === 'pages') return 'pages';
  if (route[2] === 'knowledge') {
    if (route[3] === 'diagrams')
      return (
        (
          { table: 'erd', machine: 'machine', sequence: 'sequence', wireframe: 'wire' } as Record<
            string,
            string
          >
        )[kind] || 'engineering'
      );
    return route[3] === 'work' ? 'engineering' : 'catalog';
  }
  return /process|bpmn/i.test(title)
    ? 'checkout'
    : /deployment|flow/i.test(title)
    ? 'runtime'
    : /code|components|containers|context/i.test(title)
    ? 'levels'
    : /admin|profile|sign in/i.test(hash + title)
    ? 'service'
    : 'start';
}
