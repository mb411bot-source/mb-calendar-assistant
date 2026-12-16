// Checks that a request to the Alexa endpoint really came from Amazon, for The Quaker skill.
// These are the checks Amazon requires of a self-hosted HTTPS skill endpoint:
// https://developer.amazon.com/en-US/docs/alexa/custom-skills/host-a-custom-skill-as-a-web-service.html
//
// 1. The SignatureCertChainUrl header points at Amazon's certificate bucket.
// 2. The certificate is valid now, names echo-api.amazon.com, and chains to a trusted root.
// 3. The Signature-256 header is a valid SHA-256 RSA signature of the raw request body.
// 4. The request timestamp is within 150 seconds of now.
// 5. The request is for this skill's ID.

import crypto from 'node:crypto';
import tls from 'node:tls';

// The Quaker's skill ID. Override with ALEXA_SKILL_ID (comma-separated for more than one).
const DEFAULT_SKILL_ID = 'amzn1.ask.skill.24638055-ea75-4c18-abdd-be8cd2b08065';
const MAX_SKEW_MS = 150 * 1000;
const CERT_FETCH_TIMEOUT_MS = 2500;

const allowedSkillIds = () =>
  (process.env.ALEXA_SKILL_ID || DEFAULT_SKILL_ID)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

let trustedRoots = null;
const getTrustedRoots = () => {
  if (!trustedRoots) {
    trustedRoots = tls.rootCertificates
      .map((pem) => {
        try {
          return new crypto.X509Certificate(pem);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }
  return trustedRoots;
};

// Verified signing certificates, kept for the life of the server instance.
const certCache = new Map();

export function isValidCertChainUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.hostname.toLowerCase() !== 's3.amazonaws.com') return false;
  if (url.port && url.port !== '443') return false;
  // Normalize ".." segments the way Amazon's docs describe, then check the path.
  const path = new URL(url.pathname, 'https://x').pathname;
  return path.startsWith('/echo.api/');
}

const splitPems = (text) => text.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];

async function loadSigningCert(certUrl) {
  const cached = certCache.get(certUrl);
  const now = new Date();
  if (cached && new Date(cached.validTo) > now) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CERT_FETCH_TIMEOUT_MS);
  let text;
  try {
    const res = await fetch(certUrl, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`certificate download HTTP ${res.status}`);
    text = await res.text();
  } finally {
    clearTimeout(timer);
  }

  const chain = splitPems(text).map((pem) => new crypto.X509Certificate(pem));
  if (chain.length === 0) throw new Error('no certificate in chain');
  const leaf = chain[0];

  for (const cert of chain) {
    if (new Date(cert.validFrom) > now || new Date(cert.validTo) < now) {
      throw new Error('certificate in chain is not currently valid');
    }
  }
  if (!(leaf.subjectAltName || '').split(',').some((n) => n.trim() === 'DNS:echo-api.amazon.com')) {
    throw new Error('certificate is not for echo-api.amazon.com');
  }
  for (let i = 0; i < chain.length - 1; i++) {
    if (!chain[i].checkIssued(chain[i + 1]) || !chain[i].verify(chain[i + 1].publicKey)) {
      throw new Error('certificate chain is broken');
    }
  }
  // Amazon's file includes cross-signed copies of its roots, so accept the chain when any
  // certificate in it is a trusted root (same subject and key) or was issued by one.
  const keyOf = (cert) => cert.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const roots = getTrustedRoots();
  const rooted = chain.some((cert) =>
    roots.some(
      (root) =>
        (root.subject === cert.subject && keyOf(root) === keyOf(cert)) ||
        (cert.checkIssued(root) && cert.verify(root.publicKey))
    )
  );
  if (!rooted) throw new Error('certificate chain does not lead to a trusted root');

  certCache.set(certUrl, leaf);
  return leaf;
}

// Returns null when the request is genuine, or a short reason when it is not.
// rawBody must be the exact request body text; body is the parsed JSON.
// Emergency off switch: set ALEXA_SKIP_VERIFY=1 in Vercel to turn these checks off.
export async function verifyAlexaRequest(headers, rawBody, body) {
  if (process.env.ALEXA_SKIP_VERIFY === '1') return null;
  const appId = body?.context?.System?.application?.applicationId || body?.session?.application?.applicationId;
  if (!appId || !allowedSkillIds().includes(appId)) return 'wrong skill ID';

  const ts = Date.parse(body?.request?.timestamp || '');
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MAX_SKEW_MS) return 'stale or missing timestamp';

  const certUrl = headers.get('signaturecertchainurl');
  const signature = headers.get('signature-256');
  if (!certUrl || !signature) return 'missing signature headers';
  if (!isValidCertChainUrl(certUrl)) return 'bad certificate URL';

  let cert;
  try {
    cert = await loadSigningCert(certUrl);
  } catch (err) {
    return `certificate check failed: ${err.message}`;
  }

  const ok = crypto.verify('sha256', Buffer.from(rawBody, 'utf8'), cert.publicKey, Buffer.from(signature, 'base64'));
  return ok ? null : 'signature does not match';
}
