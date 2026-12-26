// Checks the signed note ("ID token") that Google gives a person who signs in.
const KEYS = 'https://www.googleapis.com/oauth2/v3/certs', ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const LEEWAY = 60;
let cache = { until: 0, keys: [] };

const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const json = s => JSON.parse(new TextDecoder().decode(bytes(s)));
export const sha256 = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(x => x.toString(16).padStart(2, '0')).join('');

async function keyFor(kid, url) {
  const find = () => cache.keys.find(k => k.kid === kid);
  if (Date.now() < cache.until && find()) return find();
  const r = await fetch(url);
  if (!r.ok) throw new Error('google keys: ' + r.status);
  const age = +(/max-age=(\d+)/.exec(r.headers.get('cache-control') ?? '')?.[1] ?? 300);
  cache = { until: Date.now() + age * 1000, keys: (await r.json()).keys };
  return find();
}

/**
 * Returns {sub, name}, or null when the token is not to be trusted.
 * `secret` never left the device that asked for the token: Google signed its hash, so a stolen token is useless.
 */
export async function readToken(token, secret, client, { url = KEYS, now = Date.now() / 1000 } = {}) {
  try {
    const [head, body, signature] = String(token).split('.'), { alg, kid } = json(head), claims = json(body);
    if (alg !== 'RS256') return null;
    const jwk = await keyFor(kid, url);
    if (!jwk) return null;
    const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, algorithm, false, ['verify']);
    if (!await crypto.subtle.verify(algorithm, key, bytes(signature), new TextEncoder().encode(`${head}.${body}`))) return null;
    const right = ISSUERS.includes(claims.iss) && claims.aud === client && claims.exp > now - LEEWAY && claims.iat < now + LEEWAY
      && typeof claims.sub === 'string' && claims.sub && claims.nonce === await sha256(String(secret));
    return right ? { sub: claims.sub, name: claims.given_name || claims.name || '' } : null;
  } catch (e) { console.warn('token', e.message); return null; }
}
