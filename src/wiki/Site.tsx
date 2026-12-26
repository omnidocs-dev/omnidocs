import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import { search, topics, type State, type Book, type Article, type Feedback } from './model';
import { Writer, Report, Practice } from './Tools';
import './site.css';
declare const __BOOK__: Book;
const current = __BOOK__;
const book =
  current.archives?.find((b) => b.edition === new URLSearchParams(location.search).get('edition')) ?? current;
const archived = current !== book,
  official = book.articles;
const assets = archived ? './editions/' + book.edition + '/images/' : './images/';
const prefix = 'handbook:' + book.edition + ':';
const offline = location.protocol === 'file:';
const anchor = () => decodeURIComponentSafe(location.hash.slice(1).split('/')[0]);
function decodeURIComponentSafe(v: string) {
  try {
    return decodeURIComponent(v);
  } catch {
    return '';
  }
}
const local = () => {
  try {
    return JSON.parse(localStorage.getItem(prefix + 'events') || '[]');
  } catch {
    return [];
  }
};
const empty: State = { role: 'viewer', rows: [], feedback: [] };
async function api(url: string, token = '', body?: object) {
  const response = await fetch('/api/' + url, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json', 'x-omnidocs-token': token } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.headers.get('content-type')?.includes('application/json')) throw Error('Local reading mode');
  const data = await response.json();
  if (!response.ok) throw Error(data.error || 'Request failed');
  return data;
}
function App() {
  const actor = useRef('');
  const organization = new URLSearchParams(location.search).get('organization');
  const scope = !offline && !archived && !new URLSearchParams(location.search).has('print') &&
    organization && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(organization)
    ? organization : 'official';
  const [token, auth] = useState('');
  const [state, update] = useState<State>({ ...empty, feedback: scope === 'official' ? local() : [] }),
    [notice, say] = useState('');
  const [fragment, setFragment] = useState(location.hash);
  const [id, go] = useState(anchor() || localStorage.getItem(prefix + 'last') || 'start');
  const [theme, paint] = useState(localStorage.getItem('wiki-theme') || 'light');
  const [stars, mark] = useState<string[]>(JSON.parse(localStorage.getItem(prefix + 'stars') || '[]'));
  const [done, check] = useState<string[]>(JSON.parse(localStorage.getItem(prefix + 'done') || '[]'));
  const [query, ask] = useState(''),
    [level, filter] = useState(''),
    [group, limit] = useState('');
  const [nav, toggle] = useState(false),
    [mode, open] = useState(''),
    [zoom, enlarge] = useState(''),
    [print, printing] = useState(new URLSearchParams(location.search).get('print') === 'book' ? 'book' : '');
  const [answer, reply] = useState(''),
    [refs, cite] = useState<Article[]>([]);
  const [kind, pick] = useState('issue'),
    [detail, write] = useState('');
  const requestId = useRef(0);
  const field = useRef<HTMLInputElement>(null),
    modal = useRef<HTMLDialogElement>(null);
  const isOfficial = scope === 'official';
  const privateArticles: Article[] = state.rows
    .filter(
      (r, i, rows) =>
        r.stage === 'published' && rows.findIndex((o) => o.slug === r.slug && o.stage === 'published') === i
    )
    .map((r) => ({
      id: 'team-' + r.slug,
      title: r.content.split('\n')[0].replace(/^#\s*/, ''),
      text: r.content,
      level: 'Team',
      group: 'Organization',
    }));
  const all = [...privateArticles, ...official],
    article = all.find((a) => a.id === id) ?? official[0],
    index = all.indexOf(article);
  const groups = [...new Set(all.map((a) => a.group))],
    headings = topics(article.text);
  const hits = search(
    all.filter((a) => (!group || a.group === group) && (!level || a.level === level)),
    query
  );
  const network = useRef(0);
  async function load() {
    const n = ++network.current;
    try {
      const data = await api('wiki/' + scope);
      if (network.current === n) update(data);
    } catch (e) {
      if (network.current === n) {
        if (!isOfficial) {
          location.replace('./index.html');
          return;
        }
        update(empty);
        say(String(e));
      }
    }
  }
  async function send(body: object) {
    try {
      await api('wiki/' + scope, token, body);

      await load();
      say('Saved on this installation.');
      return true;
    } catch (e) {
      say(String(e));
      return false;
    }
  }
  function event(kind: string, detail = '', silent = false) {
    const data = {
      action: 'feedback',
      kind,
      detail: detail.slice(0, 1600),
      slug: article.id,
      edition: book.edition,
    };
    if (token) {
      if (silent) void api('wiki/' + scope, token, data).catch(() => {});
      else void send(data);
    } else if (isOfficial) {
      const feedback = [{ ...data, id: crypto.randomUUID(), resolved: 0 }, ...local()].slice(0, 500);
      localStorage.setItem(prefix + 'events', JSON.stringify(feedback));
      update((s) => ({ ...s, feedback }));
      if (!silent) say('Saved in this browser only. Sign in to send feedback to this installation.');
    }
  }
  function close() {
    requestId.current++;
    write('');
    open('');
    toggle(false);
    ask('');
    limit('');
    filter('');
    reply('');
    cite([]);
    say('');
  }
  useEffect(() => {
    if (!offline && !archived && !print)
      api('auth/me')
        .then(async (me) => {
          if (!me.user?.verified) {
            if (!isOfficial) location.replace('./index.html');
            return;
          }
          actor.current = me.user.id;
          auth(me.csrf);
          await load();
        })
        .catch(() => {
          if (!isOfficial) location.replace('./index.html');
        });
    async function recheck() {
      if (!actor.current || document.hidden) return;
      try {
        const me = await api('auth/me');
        if (me.user?.id !== actor.current || !me.user?.verified) {
          location.reload();
          return;
        }
        if (!isOfficial) await load();
      } catch {
        if (!isOfficial) location.replace('./index.html');
      }
    }
    const timer = isOfficial ? undefined : window.setInterval(recheck, 30000);
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    function route() {
      setFragment(location.hash);
      go(anchor() || 'start');
      close();
      window.scrollTo(0, 0);
    }
    function key(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open('search');
        field.current?.focus();
      }
      if (e.key === 'Escape') close();
    }
    window.addEventListener('hashchange', route);
    window.addEventListener('keydown', key);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('focus', recheck);
      window.removeEventListener('hashchange', route);
      window.removeEventListener('keydown', key);
    };
  }, []);
  useEffect(() => {
    if (print || !fragment.includes('/')) return;
    const target = decodeURIComponentSafe(fragment.slice(fragment.indexOf('/') + 1));
    const heading = Array.from(document.querySelectorAll('article h2')).find((h) => h.textContent === target);
    heading?.scrollIntoView();
  }, [article.id, fragment, print]);
  useEffect(() => {
    document.title =
      !isOfficial ? 'Team handbook' : print === 'book' ? 'OmniDocs Handbook · ' + book.edition : article.title + ' · OmniDocs Handbook';
    if (isOfficial) localStorage.setItem(prefix + 'last', article.id);
    if (print || (!token && !offline && !archived)) return;
    event('view', '', true);
  }, [article.id, token, scope]);
  useEffect(() => {
    if (zoom) modal.current?.showModal();
  }, [zoom]);
  function finish() {
    if (!isOfficial || done.includes(id)) return;
    const next = [...done, article.id];
    check(next);
    localStorage.setItem(prefix + 'done', JSON.stringify(next));
    event('complete', '', true);
  }
  function show(value: string) {
    open(value);
    toggle(false);
    window.scrollTo(0, 0);
  }
  function link(a: Article) {
    return (
      <a key={a.id} onClick={close} className={a.id === article.id ? 'current' : ''} href={'#' + a.id}>
        {a.title}
        {done.includes(a.id) && <small> ✓</small>}
      </a>
    );
  }
  function render(a: Article, position: number) {
    let h = 0;
    return (
      <article
        key={a.id}
        id={a.id}
        className={position > 0 && listToPrint[position - 1].group !== a.group ? 'new-chapter' : undefined}
      >
        <div className="meta">
          {a.badge && <strong>{a.badge}　</strong>}
          {archived && 'Archived · '}
          {a.group}　/　{a.level}　·　{Math.ceil(a.text.split(/\s+/).length / 190)} min read
        </div>
        {!print && !archived && ['first', 'checkout'].includes(a.id) && (
          <a className="practice" href={'./practice.html#' + a.id} onClick={() => event('start', '', true)}>
            Open Orbit practice · resets on exit
          </a>
        )}
        <Markdown
          remarkPlugins={[gfm]}
          components={{
            table: ({ node, children }) => (
              <table
                className={
                  a.bodyLength !== undefined && (node?.position?.start.offset ?? 0) >= a.bodyLength
                    ? 'control-guide'
                    : undefined
                }
              >
                {children}
              </table>
            ),
            h2: ({ children }) => <h2 id={a.id + '-' + h++}>{children}</h2>,
            a: ({ href, children }) =>
              href?.startsWith('#') ? (
                <a href={href}>{children}</a>
              ) : (
                <a href={href} target="_blank" rel="noreferrer">
                  {children}
                </a>
              ),
            img: ({ src, alt }) =>
              typeof src === 'string' && /^[a-z0-9-]+\.(png|webp|svg)$/.test(src) ? (
                <button className="photo" onClick={() => enlarge(src)}>
                  <img src={assets + src} alt={alt} />
                  {src === 'wiki-payment.webp' &&
                    [
                      [14, 56],
                      [44, 60],
                      [84, 27],
                    ].map(([x, y], i) => (
                      <b key={i} style={{ left: x + '%', top: y + '%' }}>
                        {i + 1}
                      </b>
                    ))}
                  <span>{alt}</span>
                </button>
              ) : (
                <span>{alt}</span>
              ),
            pre: ({ children }) => (
              <pre>
                <button
                  onClick={async (e) => {
                    const el = e.currentTarget;
                    try {
                      await navigator.clipboard.writeText(
                        el.parentElement?.querySelector('code')?.textContent || ''
                      );
                      el.textContent = 'Copied';
                    } catch {
                      say('Select the command and copy it manually.');
                    }
                  }}
                >
                  Copy
                </button>
                {children}
              </pre>
            ),
          }}
        >
          {a.text}
        </Markdown>
      </article>
    );
  }
  const listToPrint =
    print === 'book' ? official : print === 'chapter' ? all.filter((a) => a.group === article.group) : [article];
  return (
    <div className="handbook" data-theme={theme}>
      <header>
        <button className="hamburger" onClick={() => toggle(!nav)} aria-label="Contents">
          ☰
        </button>
        <a className="logo" href="#start" onClick={close}>
          <img src="./omnidocs-mark.svg" width="32" alt="" />
          omnidocs<span>Handbook</span>
        </a>
        <div className="find">
          <input
            ref={field}
            aria-label="Search handbook"
            placeholder="Search guides and examples"
            value={query}
            onFocus={() => show('search')}
            onChange={(e) => {
              requestId.current++;
              ask(e.target.value);
              reply('');
              cite([]);
              show('search');
            }}
          />
          <kbd>⌘ K</kbd>
        </div>
        {!isOfficial && <a href="./index.html" rel="noreferrer">Official handbook</a>}
        <button onClick={() => show('versions')}>v{book.edition} ▾</button>
        <button
          aria-label="Switch theme"
          onClick={() => {
            const t = theme === 'dark' ? 'light' : 'dark';
            paint(t);
            localStorage.setItem('wiki-theme', t);
          }}
        >
          {theme === 'dark' ? '☀' : '☾'}
        </button>
      </header>
      <div className="layout">
        <nav className={nav ? 'visible' : ''}>
          <label>Learning path · {official.slice(0, 7).filter((a) => done.includes(a.id)).length} / 7</label>
          <progress max={7} value={official.slice(0, 7).filter((a) => done.includes(a.id)).length} />
          {groups.map((g) => (
            <section key={g}>
              <h3>{g}</h3>
              {all.filter((a) => a.group === g).map(link)}
            </section>
          ))}
          <section>
            <h3>Bookmarks</h3>
            {official.filter((a) => stars.includes(a.id)).map(link)}
            <button onClick={() => show('report')}>Documentation coverage</button>
          </section>
        </nav>
        <main>
          {notice && (
            <p role="status" onClick={() => say('')}>
              {notice}
            </p>
          )}
          {mode === 'versions' ? (
            <section>
              <h1>Handbook editions</h1>
              <a href="#changes" onClick={close}>
                v{book.edition} · What's new
              </a>
              {[current, ...(current.archives ?? [])].map((b) => (
                <p key={b.edition}>
                  <a
                    href={
                      './index.html?edition=' +
                      encodeURIComponent(b.edition) +
                      '#' +
                      (b.articles.some((a) => a.id === id) ? id : 'start')
                    }
                  >
                    v{b.edition} · {b.date} {b === current ? '· Installed' : ''}
                  </a>
                </p>
              ))}
            </section>
          ) : mode === 'report' ? (
            <>
              {isOfficial && book.stats && (
                <section>
                  <h2>Interface audit</h2>
                  {book.stats.documented !== undefined && (
                    <p>
                      <strong>
                        {book.stats.documented} / {book.stats.total} (
                        {Math.round((100 * book.stats.documented) / book.stats.total)}%)
                      </strong>{' '}
                      native control sites documented across {book.stats.files} files. This measures source
                      mapping only. Browser tests cover selected workflows.
                    </p>
                  )}
                  <p>
                    Caption diagnostics · {book.stats.contextual} contextual labels · {book.stats.unmatched}{' '}
                    labels without an exact text match.
                  </p>
                  <p>
                    {book.stats.changed} interface files changed since the reference scan. Review affected
                    screenshots before release.
                  </p>
                </section>
              )}
              <Report
                articles={isOfficial ? official : privateArticles}
                state={state}
                send={async (body) => {
                  if (token) return send(body);
                  const feedback = local().map((e: Feedback) =>
                    e.id === (body as { id: string }).id ? { ...e, resolved: 1 } : e
                  );
                  localStorage.setItem(prefix + 'events', JSON.stringify(feedback));
                  update((s) => ({ ...s, feedback }));
                  return true;
                }}
              />
            </>
          ) : mode === 'write' ? (
            <Writer
              key={scope + id}
              article={
                !isOfficial && id.startsWith('team-')
                  ? { ...article, id: id.slice(5), group: 'Organization' }
                  : article
              }
              state={state}
              send={send}
              official={isOfficial}
            />
          ) : mode === 'search' ? (
            <section className="results">
              <h1>Search the handbook</h1>
              <div className="actions">
                <select value={group} aria-label="Chapter" onChange={(e) => limit(e.target.value)}>
                  <option value="">All chapters</option>
                  {groups.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
                <select value={level} aria-label="Level" onChange={(e) => filter(e.target.value)}>
                  <option value="">All levels</option>
                  {[...new Set(all.map((a) => a.level))].map((l) => (
                    <option key={l}>{l}</option>
                  ))}
                </select>
                <button onClick={close}>Close</button>
              </div>
              {!hits.length && (
                <p>
                  No results. Check the spelling or remove a filter.{' '}
                  <button onClick={() => event('miss', query)}>Report missing topic</button>
                </p>
              )}
              {state.ai && query && hits.length > 0 && isOfficial && (
                <>
                  <p>
                    Send this question and public excerpts to {state.ai.mode} provider {state.ai.host}. Keep
                    private details out.
                  </p>
                  <button
                    onClick={async () => {
                      const nonce = ++requestId.current;
                      const sources = hits.slice(0, 3);
                      cite(sources);
                      reply('Looking up sources…');
                      try {
                        const data = await api('wiki-assistant', token, {
                          question: query,
                          ids: sources.map((a) => a.id),
                          edition: book.edition,
                          ...state.ai,
                        });
                        if (requestId.current === nonce) reply(data.answer);
                      } catch (e) {
                        if (requestId.current === nonce) reply(String(e));
                      }
                    }}
                  >
                    Ask OmniDocs
                  </button>
                  <p dir="auto">{answer}</p>
                  {refs.map((a, i) => (
                    <a key={i} href={'#' + a.id}>
                      [{i + 1}] {a.title} · v{book.edition}{' '}
                      {a.picture && <img className="source-preview" alt={a.title} src={assets + a.picture} />}
                    </a>
                  ))}
                </>
              )}
              {hits.map((a) => (
                <div key={a.id}>
                  {link(a)}
                  <small>
                    {a.group} · {a.level}
                  </small>
                  {query &&
                    topics(a.text).map((topic, i) =>
                      topic.toLowerCase().includes(query.toLowerCase()) ? (
                        <button
                          key={i}
                          onClick={() => {
                            location.hash = a.id;
                            close();
                            setTimeout(() => document.getElementById(a.id + '-' + i)?.scrollIntoView(), 120);
                          }}
                        >
                          {topic}
                        </button>
                      ) : null
                    )}
                  <p>
                    {a.text
                      .split('\n')
                      .find(
                        (l) =>
                          l.length > 35 && l.toLowerCase().includes(query.toLowerCase()) && !l.startsWith('!')
                      )
                      ?.slice(0, 200)}
                  </p>
                </div>
              ))}
            </section>
          ) : (
            <>
              {print === 'book' && (
                <section className="contents">
                  <h1>OmniDocs Handbook</h1>
                  <p>
                    Orbit Commerce · Edition {book.edition} · {book.date}
                  </p>
                  <div>
                    {groups.map((g) => (
                      <section key={g}>
                        <h3>{g}</h3>
                        {all
                          .filter((a) => a.group === g)
                          .map((a) => (
                            <a key={a.id} href={'#' + a.id}>
                              {a.title}
                            </a>
                          ))}
                      </section>
                    ))}
                  </div>
                </section>
              )}
              {listToPrint.map(render)}
              {!print && (
                <footer>
                  {['checkout', 'pay'].includes(article.id) && (
                    <Practice key={article.id} payment={article.id === 'pay'} finish={finish} />
                  )}
                  <div className="actions">
                    {isOfficial && (
                      <>
                        <button onClick={finish}>
                          {done.includes(id) ? 'Completed ✓' : 'Mark complete'}
                        </button>
                        <button
                          onClick={() => {
                            const next = stars.includes(id) ? stars.filter((v) => v !== id) : [...stars, id];
                            mark(next);
                            localStorage.setItem(prefix + 'stars', JSON.stringify(next));
                          }}
                        >
                          {stars.includes(id) ? 'Remove bookmark' : 'Bookmark'}
                        </button>
                      </>
                    )}
                    <select
                      aria-label="Print or save PDF"
                      value=""
                      onChange={(e) => {
                        printing(e.target.value);
                        setTimeout(async () => {
                          await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
                          window.print();
                          printing('');
                        }, 100);
                      }}
                    >
                      <option value="" disabled>
                        Print / PDF
                      </option>
                      <option value="article">Article</option>
                      <option value="chapter">Chapter</option>
                      <option value="book">Entire handbook</option>
                    </select>
                  </div>
                  <h3>Was this helpful?</h3>
                  <div className="actions">
                    <button onClick={() => event('helpful')}>Yes</button>
                    <button onClick={() => event('unhelpful')}>No</button>
                  </div>
                  <details>
                    <summary>Report an issue or request a guide</summary>
                    <select aria-label="Feedback type" onChange={(e) => pick(e.target.value)}>
                      <option value="issue">Report an issue</option>
                      <option value="suggestion">Suggest an improvement</option>
                      <option value="tutorial">Request a tutorial</option>
                    </select>
                    <textarea
                      aria-label="Feedback"
                      placeholder="Keep private information out of feedback."
                      value={detail}
                      maxLength={1600}
                      onChange={(e) => write(e.target.value)}
                    />
                    <button
                      disabled={!detail.trim()}
                      onClick={() => {
                        event(kind, detail);
                        write('');
                      }}
                    >
                      Save feedback
                    </button>
                  </details>
                  <p>Edition updated {book.date}</p>
                  <div className="next">
                    {index > 0 && link(all[index - 1])}
                    {index + 1 < all.length && link(all[index + 1])}
                  </div>
                </footer>
              )}
            </>
          )}
        </main>
        <aside>
          <h3>On this page</h3>
          {headings.map((label, i) => (
            <button
              key={i}
              onClick={() => {
                close();
                setTimeout(() => document.getElementById(article.id + '-' + i)?.scrollIntoView(), 50);
              }}
            >
              {label}
            </button>
          ))}
          <h3>Related guides</h3>
          {all
            .filter((a) => a.id !== id && a.group === article.group)
            .slice(0, 3)
            .map(link)}
          {state.role !== 'viewer' && (
            <>
              <h3>Publishing</h3>
              <button onClick={() => show('write')}>
                {isOfficial ? 'Edit this guide' : 'Write a team guide'}
              </button>
              {[...new Set(state.rows.filter((r) => r.stage === 'draft').map((r) => r.slug))]
                .filter((slug) => state.rows.find((r) => r.slug === slug)?.stage === 'draft')
                .map((slug) => (
                  <button
                    key={slug}
                    onClick={() => {
                      go(isOfficial ? slug : 'team-' + slug);
                      show('write');
                    }}
                  >
                    Review {slug}
                  </button>
                ))}
            </>
          )}
        </aside>
      </div>
      <dialog ref={modal} onClick={() => modal.current?.close()} onClose={() => enlarge('')}>
        {zoom && <img src={assets + zoom} alt="Expanded illustration" />}
        <button>Close</button>
      </dialog>
    </div>
  );
}
createRoot(document.getElementById('book')!).render(<App />);
