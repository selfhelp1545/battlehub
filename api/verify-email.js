import { supabaseAdmin } from './supabaseAdmin.js';
import { applyCors } from './_authGuard.js';
import {
  getClientIp,
  checkVerifyBurstLimit,
  recordWrongOtpAttempt,
  clearOtpAttempts,
  destroyOtpEverywhere,
} from './_rateLimiter.js';

export default async function handler(req, res) {
  applyCors(req, res, { methods: 'OPTIONS,POST' });

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });

  try {
    const { email, otp } = req.body || {};
    if (!email || !otp) return res.status(400).json({ success: false, message: 'Email and OTP required.' });

    const cleanEmail = String(email).toLowerCase().trim();
    const cleanOtp = String(otp).trim();
    const clientIp = getClientIp(req);

    const burstCheck = await checkVerifyBurstLimit({ supabaseAdmin, email: cleanEmail, ip: clientIp });
    if (!burstCheck.allowed) {
      if (burstCheck.retryAfterSeconds) res.setHeader('Retry-After', String(burstCheck.retryAfterSeconds));
      return res.status(429).json({
        success: false,
        locked: true,
        retryAfterSeconds: burstCheck.retryAfterSeconds,
        message: burstCheck.message,
      });
    }

    // Verify OTP (exclude synthetic guard/rate_limit rows)
    const { data: otpSnaps } = await supabaseAdmin
      .from('otp_verifications')
      .select('*')
      .or(`email.ilike.${cleanEmail},id.eq.${cleanEmail}`)
      .in('type', ['verify', 'reset'])
      .order('expiresAt', { ascending: false })
      .limit(1);
    const otpSnap = Array.isArray(otpSnaps) ? otpSnaps[0] : null;

    if (otpSnap) {
      if (Date.now() > Number(otpSnap.expiresAt || 0)) {
        return res.status(400).json({ success: false, message: 'OTP has expired. Please request a new one.' });
      }
      if (String(otpSnap.otp).trim() !== cleanOtp) {
        const failInfo = await recordWrongOtpAttempt({ supabaseAdmin, firestoreDb: null, email: cleanEmail, ip: clientIp });
        if (failInfo.retryAfterSeconds) res.setHeader('Retry-After', String(failInfo.retryAfterSeconds));
        return res.status(failInfo.locked ? 429 : 400).json({
          success: false,
          locked: failInfo.locked,
          remainingAttempts: failInfo.remainingAttempts,
          retryAfterSeconds: failInfo.retryAfterSeconds,
          message: failInfo.message,
        });
      }
    } else {
      const failInfo = await recordWrongOtpAttempt({ supabaseAdmin, firestoreDb: null, email: cleanEmail, ip: clientIp });
      if (failInfo.retryAfterSeconds) res.setHeader('Retry-After', String(failInfo.retryAfterSeconds));
      return res.status(failInfo.locked ? 429 : 400).json({
        success: false,
        locked: failInfo.locked,
        message: failInfo.locked ? failInfo.message : 'No OTP requested or OTP has expired.',
      });
    }

    // Get user and update email confirmation in Supabase Auth (avoid listUsers 50-user cap & non-existent email_verified column)
    const isUuid = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
    const { data: publicUsers } = await supabaseAdmin
      .from('users')
      .select('id, auth_id, email')
      .ilike('email', cleanEmail);
    let authUserId = publicUsers?.find(u => isUuid(u?.auth_id))?.auth_id || null;

    if (!authUserId) {
      try {
        const { data: linkData } = await supabaseAdmin.auth.admin.generateLink({
          type: 'magiclink',
          email: cleanEmail
        });
        if (isUuid(linkData?.user?.id)) {
          authUserId = linkData.user.id;
        }
      } catch (e) {}
    }

    if (!authUserId && (!publicUsers || publicUsers.length === 0)) {
      return res.status(404).json({ success: false, message: 'No user found with this email address.' });
    }

    if (authUserId) {
      const { error: confirmErr } = await supabaseAdmin.auth.admin.updateUserById(authUserId, { email_confirm: true });
      if (confirmErr) {
        try {
          const { data: linkData } = await supabaseAdmin.auth.admin.generateLink({
            type: 'magiclink',
            email: cleanEmail
          });
          if (isUuid(linkData?.user?.id)) {
            authUserId = linkData.user.id;
            await supabaseAdmin.auth.admin.updateUserById(authUserId, { email_confirm: true });
          }
        } catch (e) {}
      }
      if (publicUsers && publicUsers.length > 0) {
        try {
          await supabaseAdmin.from('users').update({ auth_id: authUserId }).ilike('email', cleanEmail);
        } catch (e) {}
      }
    }

    // Clean up OTP & attempt counters
    await destroyOtpEverywhere(supabaseAdmin, null, cleanEmail);
    await clearOtpAttempts({ supabaseAdmin, email: cleanEmail });

    return res.status(200).json({ success: true, message: 'Email verified successfully.' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: err.message || 'Internal error.' });
  }
}
