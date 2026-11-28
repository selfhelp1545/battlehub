import { supabaseAdmin } from './supabaseAdmin.js';

const TRUSTED_EXACT_ORIGINS = new Set([
  'https://battlehubff.site',
  'https://www.battlehubff.site',
  'https://battlehub.site',
  'https://www.battlehub.site',
  'https://battlehub-ten.vercel.app',
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost',
  'https://localhost',
]);

const LOCAL_DEV_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{2,5})?$/i;

export function isTrustedOrigin(origin) {
  if (!origin || typeof origin !== 'string') return false;
  const trimmed = origin.trim();
  if (TRUSTED_EXACT_ORIGINS.has(trimmed)) return true;
  if (LOCAL_DEV_ORIGIN_RE.test(trimmed)) return true;
  if (/^https:\/\/battlehub-[a-z0-9-]+\.vercel\.app$/i.test(trimmed)) return true;
  return false;
}

/**
 * Sets strict allowlisted CORS headers instead of wildcard '*'.
 * Requests without an Origin header (native server/Android OkHttp) do not require ACAO,
 * while browser origins outside the whitelist do not receive Access-Control-Allow-Origin.
 */
export function applyCors(req, res, { methods = 'GET,OPTIONS,POST,PUT,DELETE', credentials = true } = {}) {
  const origin = req.headers?.origin;
  res.setHeader('Vary', 'Origin');
  if (origin && isTrustedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    if (credentials) {
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
  }
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );
}

export function getBearerToken(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
  if (typeof authHeader !== 'string') return null;
  const m = authHeader.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

/**
 * Verifies the caller's Supabase JWT using supabaseAdmin.auth.getUser(token).
 * Sends 401 and returns null if missing or invalid.
 */
export async function requireSupabaseUser(req, res) {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ success: false, error: 'Authentication required (missing Bearer token)' });
    return null;
  }

  try {
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data?.user) {
      res.status(401).json({ success: false, error: 'Invalid or expired session token' });
      return null;
    }

    const authUser = data.user;
    let profile = null;
    try {
      const { data: rows } = await supabaseAdmin
        .from('users')
        .select('id, auth_id, email, role, is_organiser, ign, full_name')
        .or(`auth_id.eq.${authUser.id},id.eq.${authUser.id}`)
        .limit(1);
      profile = Array.isArray(rows) ? rows[0] : null;
    } catch (_) {}

    return { authUser, profile, token };
  } catch (err) {
    res.status(401).json({ success: false, error: 'Session verification failed' });
    return null;
  }
}

export async function requireAdminUser(req, res) {
  const caller = await requireSupabaseUser(req, res);
  if (!caller) return null;

  const isAdmin =
    caller.profile?.role === 'admin' ||
    caller.authUser?.app_metadata?.role === 'admin';

  if (!isAdmin) {
    res.status(403).json({ success: false, error: 'Forbidden: Admin privileges required' });
    return null;
  }
  return caller;
}
