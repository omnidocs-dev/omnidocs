import test from 'node:test';
import assert from 'node:assert/strict';
import { mailDiagnostic } from '../server/service/mail-diagnostics.ts';

test('SMTP diagnostics retain only known commands, codes and numeric replies', () => {
  const result = mailDiagnostic('smtp', {
    code: 'EAUTH',
    command: 'AUTH PLAIN private-password',
    responseCode: 535,
    response: '535 5.7.8 private@example.org denied',
    message: 'private',
    stack: 'private',
  });
  assert.equal(result.reason, 'authentication');
  assert.equal(result.command, 'AUTH');
  assert.equal(result.smtpStatus, 535);
  assert.equal(result.enhancedStatus, '5.7.8');
  assert.doesNotMatch(JSON.stringify(result), /private/);
  assert.doesNotMatch(
    JSON.stringify(
      mailDiagnostic('smtp', {
        code: 'private',
        command: 'private',
        responseCode: 'private',
        response: 'private',
      })
    ),
    /private/
  );
});

test('Mail diagnostics separate transport failures, provider responses and configuration', () => {
  for (const [code, reason] of Object.entries({
    EDNS: 'dns',
    ETLS: 'tls',
    CERT_HAS_EXPIRED: 'tls',
    ECONNREFUSED: 'refused',
    ETIMEDOUT: 'timeout',
    SMTP_SECRET: 'credentials',
  })) {
    assert.equal(mailDiagnostic('smtp', { code }).reason, reason);
  }
  assert.equal(
    mailDiagnostic('smtp', { command: 'RCPT TO:<private@example.org>', responseCode: 550 }).reason,
    'recipient'
  );
  assert.equal(mailDiagnostic('smtp', { command: 'MAIL FROM', responseCode: 550 }).reason, 'sender');
  assert.equal(mailDiagnostic('smtp', { command: 'DATA', responseCode: 451 }).reason, 'temporary');
  assert.equal(mailDiagnostic('webhook', { cause: { code: 'ENOTFOUND' } }).reason, 'dns');
  assert.equal(mailDiagnostic('webhook', { httpStatus: 403 }).httpStatus, 403);
  assert.equal(mailDiagnostic('webhook', { name: 'TimeoutError' }).reason, 'timeout');
  assert.equal(mailDiagnostic('unconfigured', null).reason, 'unconfigured');
});

import { mailDebugger } from '../server/service/mail-debug.ts';
import { fixture } from './service-fixture.ts';

test('Debug output expires even during a session and never echoes SMTP secrets', (t) => {
  const rows: string[] = [];
  t.mock.method(console, 'info', (line: string) => rows.push(line));
  let now = 100;
  t.mock.method(Date, 'now', () => now);
  const debug = mailDebugger();
  const trace = debug.trace(200, 'job', 2, 'test')!;
  trace.logger.debug({ tnx: 'client' }, 'AUTH PLAIN private');
  trace.logger.debug({ tnx: 'client' }, 'private');
  trace.logger.debug({ tnx: 'client' }, 'RCPT TO:<private@example.com>');
  trace.logger.debug({ tnx: 'server' }, '550 5.1.1 private@example.com');
  trace.logger.debug({ tnx: 'message' }, 'private body');
  assert.equal(rows.length, 3);
  assert.doesNotMatch(rows.join(''), /private|example.com/);
  assert.equal(JSON.parse(rows[2]).enhancedStatus, '5.1.1');
  now = 200;
  trace.accepted('smtp');
  assert.equal(debug.trace(200, 'job', 3, 'queue'), undefined);
  const next = debug.trace(300, 'job', 3, 'queue')!;
  debug.stop();
  next.accepted('smtp');
  assert.equal(rows.length, 3);
});

test('Admin mail debug requires authorization, has a fixed duration and traces only enabled attempts', async (t) => {
  const credentials = { username: 'debug-admin', password: 'Separate-Admin-Password-123' };
  const f = await fixture(t, credentials);
  const path = '/admin/api/mail/debug';
  const login = await f.call('POST', '/admin/api/login', credentials);
  const admin = { cookie: login.cookie, csrf: login.data.csrf };
  assert.equal((await f.call('GET', path)).status, 401);
  assert.equal((await f.call('POST', path, { enabled: true }, { ...admin, csrf: 'bad' })).status, 403);
  assert.equal((await f.call('POST', path, { enabled: true, until: 9999999999999 }, admin)).status, 422);
  const state = async () => (await f.call('GET', path, undefined, admin)).data;
  assert.equal((await state()).until, 0);
  const start = Date.now();
  const on = await f.call('POST', path, { enabled: true }, admin);
  assert.equal(on.status, 200);
  assert.ok(on.data.until >= start + 900000 && on.data.until <= Date.now() + 900000);
  assert.equal((await state()).until, on.data.until);
  const rows: string[] = [];
  t.mock.method(console, 'info', (line: string) => rows.push(line));
  await f.user('private@example.com');
  const events = rows.map((r) => JSON.parse(r)).filter((r) => r.event === 'mail.debug');
  assert.ok(events.some((e) => e.channel === 'webhook' && e.stage === 'delivery.accepted'));
  assert.doesNotMatch(JSON.stringify(events), /private|example.com|verify\//);
  assert.equal((await f.call('POST', path, { enabled: false }, admin)).status, 200);
  assert.equal((await state()).until, 0);
  rows.length = 0;
  await f.user('second@example.com');
  assert.doesNotMatch(rows.join(''), /mail\.debug/);
});

test('Nodemailer socket failures preserve allowlisted underlying errors', () => {
  const socket = { code: 'ESOCKET', command: 'CONN' };
  const cert = mailDiagnostic('smtp', { ...socket, originalCode: 'ERR_TLS_CERT_ALTNAME_INVALID' });
  assert.equal(cert.reason, 'hostname');
  assert.equal(cert.code, 'ESOCKET');
  assert.equal(cert.originalCode, 'ERR_TLS_CERT_ALTNAME_INVALID');
  assert.equal(mailDiagnostic('smtp', { ...socket, originalCode: 'ECONNRESET' }).reason, 'network');
  assert.equal(mailDiagnostic('smtp', { ...socket, cause: { code: 'CERT_HAS_EXPIRED' } }).reason, 'tls');
  assert.equal(mailDiagnostic('smtp', socket).reason, 'smtp');
  assert.doesNotMatch(
    JSON.stringify(mailDiagnostic('smtp', { ...socket, originalCode: 'private' })),
    /private/
  );
});
