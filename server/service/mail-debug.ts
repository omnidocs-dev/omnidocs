import type { SQL } from './database.ts';
import { mailDiagnostic, type MailChannel } from './mail-diagnostics.ts';

const duration = 15 * 60_000;

export async function debugUntil(sql: SQL) {
  const [row] = await sql.all<{ value: string }>(
    "SELECT value FROM service_settings WHERE key='mail_debug_until'"
  );
  const end = Number(row?.value),
    now = Date.now();
  return Number.isSafeInteger(end) && end > now && end <= now + duration ? end : 0;
}

export async function setDebug(sql: SQL, enabled: boolean) {
  const end = enabled ? Date.now() + duration : 0;
  await sql.run(
    "INSERT INTO service_settings(key,value) VALUES('mail_debug_until',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    [String(end)]
  );
  return end;
}

export function mailDebugger() {
  // Invalidate in-flight callbacks on this worker when an operator stops a session.
  let generation = 0;
  function trace(until: number, mailId: string, attempt: number, source: 'queue' | 'test') {
    const started = Date.now(),
      session = generation;
    if (started >= until) return;
    let previous = started;
    function emit(stage: string, fields: Record<string, unknown> = {}) {
      const now = Date.now();
      if (now >= until || session !== generation) return;
      console.info(
        JSON.stringify({
          time: new Date(now).toISOString(),
          level: 'debug',
          event: 'mail.debug',
          mailId,
          attempt,
          source,
          stage,
          elapsedMs: now - started,
          stepMs: now - previous,
          ...fields,
        })
      );
      previous = now;
    }
    // Nodemailer transaction records can contain credentials and message envelopes.
    // Never forward the original object, format arguments, or SMTP text.
    function capture(
      meta: { tnx?: string; action?: string; remotePort?: number; cached?: boolean },
      line: unknown
    ) {
      if (typeof line !== 'string') return;
      if (meta.tnx === 'dns') emit('dns.resolved', { cached: meta.cached === true });
      if (meta.tnx === 'network' && meta.remotePort) emit('socket.connected');
      if (meta.tnx === 'smtp' && line === 'Connection upgraded with STARTTLS') emit('tls.upgraded');
      if (meta.tnx === 'smtp' && meta.action === 'authenticated') emit('auth.accepted');
      if (meta.tnx === 'client') {
        const command = /^(EHLO|HELO|STARTTLS|AUTH|MAIL FROM|RCPT TO|DATA|QUIT|RSET)(?:\s|:|$)/i.exec(
          line
        )?.[1];
        if (command) emit('smtp.command', { command: command.toUpperCase() });
      }
      if (meta.tnx === 'server') {
        const reply = /^([2345]\d\d)(?:[ -]([245]\.\d{1,3}\.\d{1,3})(?:\s|$))?/.exec(line);
        if (reply) emit('smtp.reply', { smtpStatus: Number(reply[1]), enhancedStatus: reply[2] });
      }
    }
    return {
      logger: {
        trace: capture,
        debug: capture,
        info: capture,
        warn: capture,
        error: capture,
        fatal: capture,
      },
      smtp(port: number, security: 'tls' | 'starttls', auth: boolean) {
        emit('smtp.start', { port, security, auth });
      },
      start(channel: MailChannel) {
        emit('delivery.start', { channel });
      },
      accepted(channel: MailChannel) {
        emit('delivery.accepted', { channel });
      },
      failed(channel: MailChannel, error: unknown, retrySeconds?: number) {
        emit('delivery.failed', { ...mailDiagnostic(channel, error), retrySeconds });
      },
    };
  }
  return {
    trace,
    stop: () => {
      generation++;
    },
  };
}
export type MailTrace = ReturnType<ReturnType<typeof mailDebugger>['trace']>;
