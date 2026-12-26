import {readFileSync} from 'node:fs';

// Only explicit server-side settings, never browser-exposed VITE_* variables.
// A configured file must be readable. Do not silently use stale env credentials.
export function readSecretFiles(env:NodeJS.ProcessEnv){
 for(const name of ['OMNIDOCS_AI_TOKEN','OMNIDOCS_MAIL_TOKEN','OMNIDOCS_SECURITY_ALERT_TOKEN',
  'OMNIDOCS_PAGE_TOKEN','OMNIDOCS_ENGINEERING_SOURCES','OMNIDOCS_GITHUB_CLIENT_SECRET','OMNIDOCS_GIT_SERVERS','OMNIDOCS_GITLAB_SERVERS','OMNIDOCS_ADMIN_PASSWORD_HASH',
  'OMNIDOCS_ADMIN_TOTP_SECRET','OMNIDOCS_POSTGRES_PASSWORD','DATABASE_URL']){
  const file=env[name+'_FILE'];
  if(!file)continue;
  const value=readFileSync(file,'utf8').replace(/\r?\n$/,'');
  if(!value||value.includes('\0'))throw Error('Invalid secret file for '+name);
  env[name]=value;
 }
}
