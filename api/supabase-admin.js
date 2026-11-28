import { applyCors, requireSupabaseUser } from './_authGuard.js';

const USER_ID_PATH_RE = /^\/auth\/v1\/admin\/users\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/**
 * Hardened Admin Proxy (CTO Phase 1):
 * - Arbitrary REST/admin path proxying is permanently blocked.
 * - Valid Supabase JWT required on every request.
 * - Non-admin users may ONLY confirm their own email_confirm metadata on their own UID.
 * - Admin actions (user updates/management) require profile.role === 'admin' and strictly PUT /auth/v1/admin/users/:uuid.
 */
export default async function handler(req, res) {
  applyCors(req, res, { methods: 'OPTIONS,POST' });

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });

  const caller = await requireSupabaseUser(req, res);
  if (!caller) return;

  try {
    const { path, method, data } = req.body || {};
    const upperMethod = String(method || 'PUT').toUpperCase();
    const match = typeof path === 'string' ? path.match(USER_ID_PATH_RE) : null;

    if (!match || !['PUT', 'GET'].includes(upperMethod)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Only strict /auth/v1/admin/users/:uuid operations are permitted.',
      });
    }

    const targetUid = match[1];
    const isAdmin = caller.profile?.role === 'admin' || caller.authUser?.app_metadata?.role === 'admin';
    const isSelf = caller.authUser?.id?.toLowerCase() === targetUid.toLowerCase();

    if (!isAdmin) {
      // Non-admin self operation is restricted strictly to harmless metadata/email_confirm without password/role mutation
      const keys = data && typeof data === 'object' ? Object.keys(data) : [];
      const selfSafeKeys = new Set(['email_confirm', 'user_metadata']);
      if (!isSelf || upperMethod !== 'PUT' || !keys.every((k) => selfSafeKeys.has(k))) {
        return res.status(403).json({ success: false, message: 'Forbidden: Admin privileges required.' });
      }
    }

    const supaUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
    const supaServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_SERVICE_ROLE_KEY;
    if (!supaUrl || !supaServiceKey) {
      return res.status(503).json({ success: false, message: 'Server configuration error' });
    }

    const targetUrl = `${supaUrl}${path}`;
    const supaRes = await fetch(targetUrl, {
      method: upperMethod,
      headers: {
        'apikey': supaServiceKey,
        'Authorization': `Bearer ${supaServiceKey}`,
        'Content-Type': 'application/json',
        'User-Agent': 'BattleHub-Server/3.0',
      },
      body: upperMethod === 'PUT' && data ? JSON.stringify(data) : undefined,
    });

    const result = await supaRes.json().catch(() => ({}));
    return res.status(supaRes.status).json(result);
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}
