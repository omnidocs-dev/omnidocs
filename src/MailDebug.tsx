import { useEffect, useRef, useState } from 'react';
import { adminRequest, AdminRequestError } from './admin-client';

export function MailDebug({ token, onExpired }: { token: string; onExpired: () => Promise<void> }) {
  const [end, setEnd] = useState<number>(),
    [now, tick] = useState(Date.now);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const pending = useRef(false);
  async function sync(enabled?: boolean) {
    if (pending.current) return;
    pending.current = true;
    if (enabled !== undefined) setBusy(true);
    try {
      const status = await adminRequest<{ now: number; until: number }>(
        'mail/debug',
        enabled === undefined ? undefined : { enabled },
        token
      );
      const current = Date.now();
      setEnd(current + Math.max(0, status.until - status.now));
      tick(current);
      setError('');
    } catch (e) {
      if (e instanceof AdminRequestError && e.status === 401) void onExpired();
      setError(e instanceof Error ? e.message : 'Unable to check mail debugging.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    const refresh = () => void sync();
    refresh();
    window.addEventListener('focus', refresh);
    const poll = setInterval(refresh, 30000);
    return () => {
      clearInterval(poll);
      window.removeEventListener('focus', refresh);
    };
  }, [token, onExpired]);
  const seconds = Math.max(0, Math.ceil(((end ?? 0) - now) / 1000));
  const active = seconds > 0;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return (
    <section className="admin-list admin-management-card" aria-label="Mail diagnostics">
      <h2>Mail diagnostics</h2>
      <p>
        Trace all outgoing mail and SMTP tests in the backend logs for 15 minutes. Includes connection stages,
        response codes and timing. Addresses, credentials and message content stay private.
      </p>
      {active && (
        <p>
          <strong>Debugging active</strong> ·{' '}
          <time role="timer">
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
          </time>{' '}
          remaining
        </p>
      )}
      {active && (
        <p>
          Follow delivery attempts with <code>./omnidocs logs -f backend</code> and filter by{' '}
          <code>mail.debug</code>.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <button
        type="button"
        className="button secondary"
        disabled={busy || end === undefined}
        onClick={() => void sync(!active)}
      >
        {busy
          ? 'Updating…'
          : end === undefined
          ? 'Checking status…'
          : active
          ? 'Stop debugging'
          : 'Enable debug for 15 minutes'}
      </button>
    </section>
  );
}
