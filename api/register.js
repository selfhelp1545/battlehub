import { supabaseAdmin } from './supabaseAdmin.js';
import { applyCors } from './_authGuard.js';
import { getClientIp } from './_rateLimiter.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function computeDisplayUid(rawId) {
  const str = String(rawId || '0');
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash = hash & hash;
  }
  return `BH${100000000 + (Math.abs(hash) % 900000000)}`;
}

/**
 * Dedicated public signup endpoint.
 * Replaces open proxy usage of /api/supabase-admin during registration:
 * strictly creates ONLY brand-new accounts with default 'user' role
 * and rejects already-registered emails (409).
 */
export default async function handler(req, res) {
  applyCors(req, res, { methods: 'OPTIONS,POST' });

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });

  try {
    const { email, password, fullName } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    const cleanName = String(fullName || cleanEmail.split('@')[0] || 'Player').trim().slice(0, 60);

    if (!EMAIL_RE.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }
    if (cleanPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters long.' });
    }

    // Simple IP rate check via synthetic row in otp_verifications (max 10 signups / 15m per IP)
    const clientIp = getClientIp(req);
    const ipKey = `rl:reg_ip:${String(clientIp || 'unknown').replace(/[^a-zA-Z0-9._:-]/g, '_')}`;
    const now = Date.now();
    try {
      const { data: ipRow } = await supabaseAdmin
        .from('otp_verifications')
        .select('otp, expiresAt')
        .eq('id', ipKey)
        .maybeSingle();
      if (ipRow && Number(ipRow.expiresAt) > now && Number(ipRow.otp) >= 10) {
        return res.status(429).json({ success: false, message: 'Too many signup attempts. Please wait a few minutes.' });
      }
      const nextCount = (ipRow && Number(ipRow.expiresAt) > now) ? (Number(ipRow.otp) + 1) : 1;
      await supabaseAdmin.from('otp_verifications').upsert({
        id: ipKey,
        email: `__sec__${ipKey}`,
        otp: String(nextCount),
        name: 'rate_limit',
        type: 'rate_limit',
        expiresAt: (ipRow && Number(ipRow.expiresAt) > now) ? Number(ipRow.expiresAt) : (now + 15 * 60 * 1000),
        createdAt: new Date(now).toISOString(),
      }, { onConflict: 'id' });
    } catch (_) {}

    const { data: existingRows } = await supabaseAdmin
      .from('users')
      .select('id, auth_id')
      .ilike('email', cleanEmail)
      .limit(1);

    if (Array.isArray(existingRows) && existingRows.length > 0 && existingRows[0]?.auth_id) {
      return res.status(409).json({ success: false, message: 'This email is already registered. Please login instead.' });
    }

    const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email: cleanEmail,
      password: cleanPassword,
      email_confirm: true,
      user_metadata: {
        full_name: cleanName,
        ign: cleanName,
      },
    });

    if (createErr) {
      const msg = String(createErr.message || '').toLowerCase();
      if (msg.includes('already') || msg.includes('exists') || msg.includes('registered') || createErr.status === 422) {
        return res.status(409).json({ success: false, message: 'This email is already registered. Please login instead.' });
      }
      return res.status(400).json({ success: false, message: createErr.message || 'Registration failed' });
    }

    const supaUser = created?.user;
    if (!supaUser?.id) {
      return res.status(500).json({ success: false, message: 'Registration failed to create user.' });
    }

    const uid = computeDisplayUid(supaUser.id);
    const nowIso = new Date().toISOString();

    await supabaseAdmin.from('users').upsert([{
      id: supaUser.id,
      auth_id: supaUser.id,
      email: cleanEmail,
      unique_id: uid,
      ign: cleanName,
      full_name: cleanName,
      avatar_url: '',
      role: 'user',
      created_date: nowIso,
    }], { onConflict: 'id' });

    await supabaseAdmin.from('wallets').upsert([{
      id: supaUser.id,
      user_id: supaUser.id,
      bh_coin_balance: 0,
      diamond_balance: 0,
      created_date: nowIso,
    }], { onConflict: 'id' });

    return res.status(200).json({
      success: true,
      user: { id: supaUser.id, email: cleanEmail },
      id: supaUser.id,
      unique_id: uid,
    });
  } catch (err) {
    console.error('[register] Error:', err);
    return res.status(500).json({ success: false, message: err.message || 'Internal registration error' });
  }
}
