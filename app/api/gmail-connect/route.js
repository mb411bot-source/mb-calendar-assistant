// One-time helper to renew GMAIL_REFRESH_TOKEN for the "what's new" question.
// Open https://mb411.vercel.app/api/gmail-connect, sign in as mb411bot@gmail.com and allow
// read-only Gmail access. The page then shows a new refresh token to paste into Vercel.
// It uses the client id and secret already stored in Vercel, so nobody has to copy them.
import { NextResponse } from 'next/server';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

const REDIRECT_URI = 'https://mb411.vercel.app/api/gmail-connect';
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const STATE_COOKIE = 'gmail_connect_state';

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const page = (title, body, status = 200) =>
  new NextResponse(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;line-height:1.5}
textarea{width:100%;height:90px;font-family:monospace}</style></head>
<body><h1>${escapeHtml(title)}</h1>${body}</body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } }
  );

export async function GET(request) {
  const { GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET } = process.env;
  if (!GMAIL_CLIENT_ID || !GMAIL_CLIENT_SECRET) {
    return page('Gmail is not set up', '<p>GMAIL_CLIENT_ID or GMAIL_CLIENT_SECRET is missing in Vercel.</p>', 500);
  }
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');

  if (error) return page('Google did not allow access', `<p>${escapeHtml(error)}</p>`, 400);

  if (!code) {
    const state = crypto.randomBytes(16).toString('hex');
    const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    auth.search = new URLSearchParams({
      client_id: GMAIL_CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: SCOPE,
      access_type: 'offline',
      prompt: 'consent',
      login_hint: 'mb411bot@gmail.com',
      state
    }).toString();
    const res = NextResponse.redirect(auth.toString());
    res.cookies.set(STATE_COOKIE, state, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 600, path: '/api/gmail-connect' });
    return res;
  }

  const expected = request.cookies.get(STATE_COOKIE)?.value;
  if (!expected || expected !== url.searchParams.get('state')) {
    return page('Please start again', '<p><a href="/api/gmail-connect">Start over</a>. The sign-in link expired or was opened in another browser.</p>', 400);
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code,
      client_id: GMAIL_CLIENT_ID,
      client_secret: GMAIL_CLIENT_SECRET,
      redirect_uri: REDIRECT_URI,
      grant_type: 'authorization_code'
    }),
    cache: 'no-store'
  });
  const tokens = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokens.refresh_token) {
    const why = tokens.error_description || tokens.error || `HTTP ${tokenRes.status}`;
    return page('Could not get a new key', `<p>${escapeHtml(why)}</p><p><a href="/api/gmail-connect">Try again</a></p>`, 400);
  }

  let email = '';
  try {
    const profile = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
      headers: { authorization: `Bearer ${tokens.access_token}` },
      cache: 'no-store'
    }).then((r) => r.json());
    email = profile.emailAddress || '';
  } catch {}

  const res = page(
    'New Gmail key',
    `<p>Signed in as <b>${escapeHtml(email || 'unknown')}</b>.${email && email !== 'mb411bot@gmail.com' ? ' <b>This is not mb411bot@gmail.com. Start over with that account.</b>' : ''}</p>
<p>Copy this value into the <b>GMAIL_REFRESH_TOKEN</b> environment variable in Vercel (Production and Preview), then redeploy.</p>
<textarea readonly onclick="this.select()">${escapeHtml(tokens.refresh_token)}</textarea>
<p>Close this page when you are done. It is shown only once.</p>`
  );
  res.cookies.delete(STATE_COOKIE);
  return res;
}
