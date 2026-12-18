BEGIN;
DELETE FROM admin_mfa_pending;
DELETE FROM admin_sessions;
DELETE FROM sessions;
DELETE FROM auth_tokens;
DELETE FROM zitadel_flows;
DELETE FROM mail_outbox WHERE subject IN ('Verify your OmniDocs email','Your OmniDocs registration was approved','Reset your OmniDocs password')
 OR subject LIKE 'Invitation to %' OR subject LIKE 'Read-only access to %';
UPDATE invitations SET revoked=1 WHERE accepted=0 AND revoked=0;
UPDATE shares SET revoked=1 WHERE revoked=0;
COMMIT;
