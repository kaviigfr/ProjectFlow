import { pathToFileURL } from 'node:url';

export function validateHostingEnv(env) {
  function https(name) {
    const url = new URL(env[name]);
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password || url.search || url.hash
        || (url.pathname !== '/' && url.pathname !== '')) throw new Error('Invalid hosting configuration');
    return url;
  }
  for (const name of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SITE_URL', 'NEXT_PUBLIC_API_URL']) https(name);
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
  // This preparation supports modern publishable keys only, never JWT service-role keys.
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) throw new Error('Invalid hosting configuration');
  if (Object.keys(env).some(name => name.startsWith('NEXT_PUBLIC_')
      && /(SECRET|PASSWORD|PRIVATE|SERVICE_ROLE|OUTBOX|DB_)/.test(name))) throw new Error('Invalid hosting configuration');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { validateHostingEnv(process.env); console.log('Hosting environment shape validated; hosted acceptance still required.'); }
  catch { console.error('Hosting environment rejected; no values logged. See Phase 15B.'); process.exitCode = 1; }
}
