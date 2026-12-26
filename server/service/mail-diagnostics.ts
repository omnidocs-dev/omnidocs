// Transport messages, server replies and envelope fields can contain account data.
// Copy only known constants and numeric status codes into logs and admin responses.
export type MailChannel = 'smtp' | 'webhook' | 'local' | 'settings' | 'unconfigured';

const hints = {
  settings: 'Could not load delivery settings. Check the service settings and database.',
  unconfigured: 'No delivery channel is enabled. Enable SMTP or configure the mail webhook.',
  credentials: 'Cannot read the saved SMTP password. Check the original .smtp-key file and its permissions.',
  dns: 'Cannot resolve the mail host. Check the hostname and backend DNS.',
  timeout: 'The connection timed out. Check outbound access, port and TLS mode.',
  refused: 'Connection refused. Check the destination port and mail listener.',
  network: 'Check the network route and outbound firewall from the backend.',
  hostname: 'Certificate name mismatch. Check Host or set TLS Server Name (SNI) to a DNS name covered by the certificate.',
  tls: 'Check the TLS mode, certificate hostname, expiry and trust chain.',
  authentication: 'Check SMTP credentials, app password and provider authentication policy.',
  sender: 'Check that the sending account is allowed to use the From address.',
  recipient: 'Check the recipient address and relay permissions.',
  data: 'Check message size, sender policy and provider filtering.',
  temporary: 'The SMTP server reported a temporary failure. Check service availability and rate limits.',
  smtp: 'Check the SMTP provider logs and connection settings.',
  webhook: 'Check the webhook endpoint, authorization and HTTP response status.',
  local: 'Check the development mail directory, permissions and available space.',
};
const codes = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'EDNS',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ESOCKET',
  'ECONNECTION',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
  'ETLS',
  'EAUTH',
  'EENVELOPE',
  'EMESSAGE',
  'EPROTOCOL',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_REVOKED',
  'UNABLE_TO_GET_ISSUER_CERT',
  'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION',
  'ERR_SSL_SSLV3_ALERT_HANDSHAKE_FAILURE',
  'ERR_SSL_DH_KEY_TOO_SMALL',
  'ERR_SSL_EE_KEY_TOO_SMALL',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'ERR_SSL_WRONG_VERSION_NUMBER',
  'EACCES',
  'ENOENT',
  'ENOSPC',
  'EROFS',
  'SMTP_SECRET',
  'UND_ERR_CONNECT_TIMEOUT',
]);
type Failure = {
  code?: string;
  originalCode?: string;
  name?: string;
  cause?: Failure;
  responseCode?: number;
  response?: string;
  command?: string;
  httpStatus?: number;
};

export function mailDiagnostic(channel: MailChannel, error: unknown) {
  const e = (error ?? {}) as Failure;
  // Nodemailer replaces socket error codes while preserving the original on the error.
  const allowed = (value?: string) => (value && codes.has(value) ? value : undefined);
  const code = allowed(e.code) ?? allowed(e.cause?.code);
  const originalCode = allowed(e.originalCode) ?? allowed(e.cause?.code);
  const smtp = channel === 'smtp';
  const smtpStatus =
    smtp &&
    typeof e.responseCode === 'number' &&
    Number.isInteger(e.responseCode) &&
    e.responseCode >= 400 &&
    e.responseCode <= 599
      ? e.responseCode
      : undefined;
  const httpStatus =
    channel === 'webhook' &&
    typeof e.httpStatus === 'number' &&
    Number.isInteger(e.httpStatus) &&
    e.httpStatus >= 300 &&
    e.httpStatus <= 599
      ? e.httpStatus
      : undefined;
  const enhancedStatus =
    smtpStatus && typeof e.response === 'string'
      ? /^[45]\d\d[ -]([45]\.\d{1,3}\.\d{1,3})(?:\s|$)/.exec(e.response)?.[1]
      : undefined;
  const command =
    smtp && typeof e.command === 'string'
      ? /^(AUTH|CONN|EHLO|HELO|STARTTLS|MAIL FROM|RCPT TO|DATA)(?:\s|:|$)/i.exec(e.command)?.[1].toUpperCase()
      : undefined;
  function classify(code?: string): keyof typeof hints {
    if (channel === 'settings' || channel === 'unconfigured' || channel === 'local') return channel;
    if (code === 'ERR_TLS_CERT_ALTNAME_INVALID') return 'hostname';
    if (code === 'SMTP_SECRET') return 'credentials';
    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EDNS') return 'dns';
    if (code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT' || e.name === 'TimeoutError')
      return 'timeout';
    if (code === 'ECONNREFUSED') return 'refused';
    if (
      code === 'ETLS' ||
      code?.includes('CERT') ||
      code?.includes('SSL') ||
      code?.includes('SIGNATURE') ||
      command === 'STARTTLS'
    )
      return 'tls';
    if (code && ['ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE'].includes(code)) return 'network';
    if (channel === 'webhook') return channel;
    if (smtpStatus && smtpStatus < 500) return 'temporary';
    if (code === 'EAUTH' || command === 'AUTH' || smtpStatus === 535) return 'authentication';
    if (command === 'MAIL FROM') return 'sender';
    if (command === 'RCPT TO') return 'recipient';
    if (command === 'DATA' || code === 'EMESSAGE') return 'data';
    return 'smtp';
  }
  const reason = classify(originalCode ?? code);
  return {
    channel,
    reason,
    code,
    originalCode: originalCode !== code ? originalCode : undefined,
    command,
    smtpStatus,
    enhancedStatus,
    httpStatus,
    hint: hints[reason],
  };
}
