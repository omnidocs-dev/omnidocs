import { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import { contextTopic, search, type Book } from './model';
import './help.css';

export function Handbook() {
  const ref = useRef<HTMLDialogElement>(null);
  const [book, setBook] = useState<Book>(),
    [key, select] = useState('start'),
    [query, setQuery] = useState(''),
    [error, fail] = useState('');
  useEffect(() => {
    if (location.protocol === 'file:') return;
    function show() {
      if (document.querySelector('dialog[open]')) return;
      const topic = contextTopic(location.hash, document.querySelector('h1')?.textContent || '');
      select(
        location.pathname.startsWith('/admin')
          ? 'operations'
          : document.querySelector('.service-header') && topic === 'start'
          ? 'team'
          : document.querySelector('.canvas-edit-tool')
          ? 'editing'
          : topic
      );
      setQuery('');
      fail('');
      ref.current?.showModal();
      fetch('/wiki/book.json', { cache: 'no-cache' })
        .then((r) => r.json())
        .then(setBook)
        .catch(() => fail('The handbook is missing. Build or install the documentation package.'));
    }
    function keydown(e: KeyboardEvent) {
      if (e.key === 'F1') {
        e.preventDefault();
        show();
      }
    }
    window.addEventListener('keydown', keydown);
    window.addEventListener('omnidocs:handbook', show);
    return () => {
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('omnidocs:handbook', show);
    };
  }, []);
  const item = book?.articles.find((a) => a.id === key);
  return (
    <dialog
      className="wiki-help"
      ref={ref}
      aria-label="Handbook"
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (e.target === ref.current) ref.current.close();
      }}
    >
      <div>
        <header>
          <strong>Handbook {book?.edition}</strong>
          <a target="_blank" rel="noreferrer" href={'/wiki/index.html#' + key}>
            Full guide ↗
          </a>
          <button type="button" onClick={() => ref.current?.close()}>
            Close
          </button>
        </header>
        <input
          type="search"
          placeholder="Find a guide"
          aria-label="Find a guide"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {error || (!book && 'Loading…')}
        {book && query && (
          <div>
            {search(book.articles, query).map((a) => (
              <button
                type="button"
                key={a.id}
                onClick={() => {
                  select(a.id);
                  setQuery('');
                }}
              >
                {a.title}
              </button>
            ))}
          </div>
        )}
        {item && !query && (
          <section key={key}>
            <Markdown
              remarkPlugins={[gfm]}
              components={{
                img: ({ src, alt }) => <img alt={alt} src={'/wiki/images/' + src} />,
                a: ({ href, children }) => (
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={href?.startsWith('#') ? '/wiki/index.html' + href : href}
                  >
                    {children}
                  </a>
                ),
              }}
            >
              {item.text}
            </Markdown>
          </section>
        )}
      </div>
    </dialog>
  );
}
