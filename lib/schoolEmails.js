// Recent school emails for "what's new this week?" on The Quaker.
//
// Reads the mailbox behind the GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET / GMAIL_REFRESH_TOKEN
// Vercel variables: the last 8 days of Moses Brown emails, the MB Weekly newsletter, and the
// class-rep emails Rory forwards. It follows the same privacy rule as the WhatsApp forwarder:
// any email that mentions Ruby or Rory is skipped (except "Ruby Bridges", a school event),
// and phone numbers are removed before anything is spoken.

const QUERY =
  'newer_than:8d -in:chats (from:mosesbrown.org OR from:myenotice.com OR from:thao.conklin@gmail.com OR from:brittanyj.soto@gmail.com OR from:rory.will@gmail.com)';
const CACHE_MS = 20 * 60 * 1000;
const MAX_EMAILS = 8;
const TEXT_PER_EMAIL = 1200;

let cache = { at: 0, emails: null };

const mentionsFamily = (text) => /\b(ruby|rory)\b/i.test(String(text).replace(/ruby bridges/gi, ''));
const stripPhones = (text) => String(text).replace(/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g, '');

async function fetchJson(url, options = {}, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal, cache: 'no-store' });
    if (!res.ok) {
      let detail = '';
      try { const j = await res.json(); detail = j.error?.message || j.error_description || j.error || ''; } catch {}
      throw new Error(`${new URL(url).hostname} HTTP ${res.status}${detail ? ` ${String(detail).slice(0, 80)}` : ''}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function accessToken() {
  const { GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN } = process.env;
  if (!GMAIL_CLIENT_ID || !GMAIL_CLIENT_SECRET || !GMAIL_REFRESH_TOKEN) throw new Error('Gmail is not configured');
  const body = new URLSearchParams({
    client_id: GMAIL_CLIENT_ID,
    client_secret: GMAIL_CLIENT_SECRET,
    refresh_token: GMAIL_REFRESH_TOKEN,
    grant_type: 'refresh_token'
  });
  const json = await fetchJson('https://oauth2.googleapis.com/token', { method: 'POST', body });
  return json.access_token;
}

const b64 = (data) => Buffer.from(String(data || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

function bodyText(payload) {
  const parts = [];
  const walk = (p) => {
    if (!p) return;
    if (p.mimeType === 'text/plain' && p.body?.data) parts.push({ kind: 'text', data: b64(p.body.data) });
    else if (p.mimeType === 'text/html' && p.body?.data) parts.push({ kind: 'html', data: b64(p.body.data) });
    (p.parts || []).forEach(walk);
  };
  walk(payload);
  const text = parts.find((x) => x.kind === 'text' && x.data.trim().length > 80);
  const raw = text ? text.data : (parts.find((x) => x.kind === 'html') || parts[0] || { data: '' }).data;
  return raw
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#\d+;|&[a-z]+;/gi, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^-+ ?Forwarded message ?-+[\s\S]*?\n\s*\n/m, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const header = (msg, name) =>
  (msg.payload?.headers || []).find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

// Returns [{ subject, from, date, text }] newest first, or throws if Gmail can't be read.
export async function recentSchoolEmails() {
  if (cache.emails && Date.now() - cache.at < CACHE_MS) return cache.emails;
  const token = await accessToken();
  const auth = { headers: { Authorization: `Bearer ${token}` } };
  const list = await fetchJson(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=15&q=${encodeURIComponent(QUERY)}`,
    auth
  );
  const ids = (list.messages || []).map((m) => m.id);
  const messages = await Promise.all(
    ids.map((id) =>
      fetchJson(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`, auth).catch(() => null)
    )
  );
  const emails = [];
  for (const msg of messages) {
    if (!msg) continue;
    const subject = header(msg, 'Subject').replace(/^(fwd?|fw):\s*/i, '');
    const text = bodyText(msg.payload);
    if (mentionsFamily(`${subject} ${text}`)) continue;
    emails.push({
      subject: stripPhones(subject),
      from: header(msg, 'From').replace(/<.*>/, '').replace(/"/g, '').trim(),
      date: new Date(Number(msg.internalDate)).toISOString().slice(0, 10),
      text: stripPhones(text).slice(0, TEXT_PER_EMAIL)
    });
    if (emails.length >= MAX_EMAILS) break;
  }
  cache = { at: Date.now(), emails };
  return emails;
}

export const isWhatsNewQuestion = (q) =>
  /\bwhat'?s new\b|\bwhat is new\b|\bany(thing)? new\b|\bany news\b|\bthe news\b|\bnewsletter\b|\bmb weekly\b|\bannouncements?\b|\bschool emails?\b/i.test(
    String(q || '')
  );
