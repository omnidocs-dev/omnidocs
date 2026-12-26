import { useState, useRef } from 'react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import type { Article, State } from './model';
type Send = (body: object) => Promise<boolean>;
export function Writer({
  article,
  state,
  send,
  official,
}: {
  article: Article;
  state: State;
  send: Send;
  official: boolean;
}) {
  const [id, select] = useState(official || article.group === 'Organization' ? article.id : '');
  const history = state.rows.filter((r) => r.slug === id),
    last = history[0];
  const [draft, set] = useState(
    last?.content ?? (official ? article.text.slice(0, article.bodyLength) : '# New guide\n\n## Steps\n\n1. ')
  );
  const [base, setBase] = useState(last?.revision ?? 0);
  const [visual, changeView] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  function insert(left: string, right = '') {
    const el = area.current!;
    const from = el.selectionStart,
      to = el.selectionEnd;
    set(draft.slice(0, from) + left + draft.slice(from, to) + right + draft.slice(to));
    el.focus();
  }
  return (
    <section className="utility">
      <h2>{official ? 'Propose an official edit' : 'Organization editor'}</h2>
      <p>
        {official
          ? 'Approval prepares a Markdown file for Git review. The live edition changes on rebuild.'
          : 'A second reviewer must publish each draft. Earlier versions remain available below.'}
      </p>
      {!official && (
        <label>
          Article ID{' '}
          <input
            value={id}
            onChange={(e) => {
              select(e.target.value);
              setBase(0);
            }}
            placeholder="checkout-guide"
          />
        </label>
      )}
      <div className="actions">
        <button onClick={() => changeView(!visual)}>{visual ? 'Edit Markdown' : 'Edit blocks'}</button>
      </div>
      {visual ? (
        <div className="visual-blocks">
          {draft.split(/(\n{2,})/).map((block, i, blocks) => {
            if (i % 2 !== 0) return null;
            const prefix = block.match(/^#{1,4} /)?.[0] ?? '';
            return (
              <label key={i}>
                {prefix ? 'Heading ' + (prefix.length - 1) : 'Text or Markdown'}
                <textarea
                  rows={prefix ? 1 : Math.min(12, Math.ceil(block.length / 68) + 1)}
                  value={block.slice(prefix.length)}
                  onChange={(e) => {
                    blocks[i] = prefix + e.target.value;
                    set(blocks.join(''));
                  }}
                />
              </label>
            );
          })}
          <button onClick={() => set(draft + '\n\n## New section\n\nAdd the next step.')}>Add section</button>
        </div>
      ) : (
        <>
          <div className="actions">
            <button onClick={() => insert('**', '**')}>Bold</button>
            <button onClick={() => insert('\n## ')}>Heading</button>
            <button onClick={() => insert('\n1. ')}>Step</button>
            <button onClick={() => insert('[', '](#start)')}>Link</button>
          </div>
          <textarea ref={area} rows={12} value={draft} onChange={(e) => set(e.target.value)} />
        </>
      )}
      <details open>
        <summary>Preview</summary>
        <Markdown
          remarkPlugins={[gfm]}
          components={{
            img: ({ alt, src }) =>
              typeof src === 'string' && /^[a-z0-9-]+\.(png|webp|svg)$/.test(src) ? (
                <img alt={alt} src={'./images/' + src} style={{ maxWidth: '100%' }} />
              ) : (
                <span>{alt}</span>
              ),
            a: ({ children }) => <span>{children}</span>,
          }}
        >
          {draft}
        </Markdown>
      </details>
      <div className="actions">
        <button
          disabled={!id || draft.trim() === ''}
          onClick={async () => {
            if (await send({ action: 'draft', slug: id, content: draft, base })) setBase(base + 1);
          }}
        >
          Submit draft
        </button>
        {last?.stage === 'draft' && draft === last.content && (
          <button
            onClick={async () => {
              if (await send({ action: 'publish', slug: id, base: last.revision }))
                setBase(last.revision + 1);
            }}
          >
            {official ? 'Approve for Git' : 'Publish'}
          </button>
        )}
      </div>
      {history.map((r) => (
        <p key={r.revision}>
          v{r.revision} · {r.stage}{' '}
          <button
            onClick={() => {
              set(r.content);
              setBase(last.revision);
            }}
          >
            Load a copy
          </button>{' '}
          {r.stage === 'approved' && (
            <a
              href={'data:text/markdown;charset=utf-8,' + encodeURIComponent(r.content)}
              download={(article.source?.split('/').pop() || id) + '.md'}
            >
              Download Markdown
            </a>
          )}
        </p>
      ))}
    </section>
  );
}
export function Report({ articles, state, send }: { articles: Article[]; state: State; send: Send }) {
  return (
    <section className="utility">
      <h2>Documentation coverage</h2>
      <p>Sites counts documented source occurrences. Related buttons and choices can share instructions.</p>
      <table>
        <thead>
          <tr>
            <th>Topic</th>
            <th>Sites</th>
            <th>Image</th>
            <th>Practice</th>
            <th>Views</th>
            <th>Lab starts</th>
            <th>Completed</th>
            <th>Helpful / votes</th>
          </tr>
        </thead>
        <tbody>
          {articles.map((a) => {
            const count = (kind: string) =>
              state.feedback.filter((e) => e.slug === a.id && e.kind === kind).length;
            return (
              <tr key={a.id}>
                <td>
                  <a href={'#' + a.id}>{a.title}</a>
                </td>
                <td>{a.controlCount ?? '—'}</td>
                <td>{/!\[/.test(a.text) ? 'Yes' : 'Missing'}</td>
                <td>{['first', 'checkout', 'pay'].includes(a.id) ? 'Yes' : '—'}</td>
                <td>{count('view')}</td>
                <td>{count('start')}</td>
                <td>{count('complete')}</td>
                <td>
                  {count('helpful')} / {count('helpful') + count('unhelpful')}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3>Feedback and unsuccessful searches</h3>
      <p>Latest 500 events for this scope. Offline entries stay in this browser.</p>
      {state.feedback
        .filter((e) => !['view', 'complete', 'start'].includes(e.kind))
        .map((e) => (
          <p key={e.id}>
            {e.slug} · {e.edition} · {e.kind} {e.detail}{' '}
            {e.resolved ? (
              'Resolved'
            ) : (
              <button onClick={() => send({ action: 'resolve', id: e.id })}>Resolve</button>
            )}
          </p>
        ))}
    </section>
  );
}
export function Practice({ payment, finish }: { payment: boolean; finish: () => void }) {
  const key = 'orbit-tour-' + payment;
  const [step, advance] = useState(Number(localStorage.getItem(key)) || 0),
    [amount, set] = useState(''),
    [hint, tell] = useState('');
  const steps = payment
    ? [
        'Try an amount below 100 to test the guard.',
        'Now pay exactly 100 to test the boundary.',
        'Receipt opened. Both branches passed.',
      ]
    : [
        'Select the task that authorizes payment.',
        'Choose the component that handles the provider call.',
        'Find the team that owns Payment Adapter.',
        'Correct. Commerce team owns the adapter.',
      ];
  const choices = [
    ['Validate checkout', 'Authorize payment', 'Save paid order'],
    ['Web Storefront', 'Payment Adapter', 'Commerce Database'],
    ['Operations', 'Commerce team', 'Support'],
  ];
  function move(next: number) {
    localStorage.setItem(key, String(next));
    advance(next);
    tell('');
    set('');
    if (next === steps.length - 1) finish();
  }
  return (
    <section className="utility">
      <h2>Orbit Commerce practice</h2>
      <p>
        Isolated exercise · Step {step + 1} of {steps.length}
      </p>
      <strong>{steps[step]}</strong>
      {step < steps.length - 1 &&
        (payment ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (step === 0 ? Number(amount) < 100 : Number(amount) === 100) move(step + 1);
              else tell('Check the boundary in the rule amount >= 100.');
            }}
          >
            <input
              required
              min="0"
              type="number"
              value={amount}
              onChange={(e) => set(e.target.value)}
              aria-label="Payment amount"
            />
            <button>Pay</button>
          </form>
        ) : (
          <div className="actions">
            {choices[step]?.map((v, i) => (
              <button
                key={v}
                onClick={() =>
                  i === 1 ? move(step + 1) : tell('Check the previous screenshot and try again.')
                }
              >
                {v}
              </button>
            ))}
          </div>
        ))}
      <p role="status">{hint}</p>
      <button onClick={() => move(0)}>Reset exercise</button>
    </section>
  );
}
