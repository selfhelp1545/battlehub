import { Capacitor } from '@capacitor/core';
import { supabase } from '@/lib/supabaseClient';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Authenticated Supabase User Updater (Web & Native APK)
 * Always routes via backend /api/supabase-admin with caller's Supabase Bearer JWT.
 * Zero service_role keys exist in client/APK bundles.
 */
export async function updateSupabaseUserAdmin(userId, updatePayload) {
  if (!userId || !UUID_REGEX.test(userId)) {
    return { data: null, error: new Error('Invalid user UUID for admin update') };
  }

  const { data: sessData } = await supabase.auth.getSession().catch(() => ({ data: null }));
  const token = sessData?.session?.access_token;
  if (!token) {
    return { data: null, error: new Error('Authentication required') };
  }

  const path = `/auth/v1/admin/users/${userId}`;
  const endpoints = Capacitor.isNativePlatform()
    ? ['https://www.battlehubff.site/api/supabase-admin']
    : ['/api/supabase-admin', '/api/local/supabase-admin'];

  let lastError = null;
  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ path, method: 'PUT', data: updatePayload }),
      });

      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        return { data, error: null };
      }
      const data = await res.json().catch(() => ({}));
      lastError = new Error(data.message || data.error || data.msg || `Server error (${res.status})`);
      if (res.status === 401 || res.status === 403) break;
    } catch (fErr) {
      lastError = fErr;
    }
  }

  return { data: null, error: lastError || new Error('Update failed') };
}

/**
 * Dedicated public signup via /api/register (replaces open admin proxy during registration)
 */
export async function registerAccountViaApi({ email, password, fullName }) {
  const endpoints = getClientEndpoints('/api/register');
  let lastError = null;

  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, fullName }),
      });
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) continue;
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        return { data, error: null };
      }
      const err = new Error(data.message || `Registration failed (${res.status})`);
      err.status = res.status;
      if (res.status === 409 || res.status === 400 || res.status === 429) {
        return { data: null, error: err };
      }
      lastError = err;
    } catch (fErr) {
      lastError = fErr;
    }
  }

  return { data: null, error: lastError || new Error('Registration endpoint unavailable') };
}

export async function createSupabaseUserAdmin(createPayload) {
  return registerAccountViaApi({
    email: createPayload?.email,
    password: createPayload?.password,
    fullName: createPayload?.user_metadata?.full_name || createPayload?.user_metadata?.ign,
  });
}

function getClientEndpoints(path) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (Capacitor.isNativePlatform()) {
    return [`https://www.battlehubff.site${cleanPath}`];
  }
  return [cleanPath, cleanPath.replace('/api/', '/api/local/'), `https://www.battlehubff.site${cleanPath}`];
}

function generateClientCsprngOtp() {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

async function checkSupabaseFallbackLockout(cleanEmail) {
  const safeKey = `guard:otp:${cleanEmail.replace(/[^a-z0-9@._:-]/g, '_')}`;
  try {
    const { data } = await supabase
      .from('otp_verifications')
      .select('otp, expiresAt')
      .eq('id', safeKey)
      .maybeSingle();

    if (data && Number(data.otp) >= 5 && Number(data.expiresAt) > Date.now()) {
      const waitMs = Number(data.expiresAt) - Date.now();
      const mins = Math.floor(waitMs / 60000);
      const secs = Math.ceil((waitMs % 60000) / 1000);
      const waitStr = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
      throw new Error(`Too many wrong OTP attempts. Please wait ${waitStr} before trying again.`);
    }
  } catch (err) {
    if (err.message?.includes('Too many wrong OTP attempts')) throw err;
  }
}

async function recordSupabaseFallbackFailure(cleanEmail) {
  const safeKey = `guard:otp:${cleanEmail.replace(/[^a-z0-9@._:-]/g, '_')}`;
  const now = Date.now();
  const lockoutMs = 15 * 60 * 1000;
  try {
    const { data } = await supabase
      .from('otp_verifications')
      .select('otp, expiresAt')
      .eq('id', safeKey)
      .maybeSingle();

    const prevCount = (data && Number(data.expiresAt) > now) ? (Number(data.otp) || 0) : 0;
    const nextCount = prevCount + 1;
    const expiresAt = (data && Number(data.expiresAt) > now && nextCount < 5) ? Number(data.expiresAt) : (now + lockoutMs);

    await supabase.from('otp_verifications').upsert({
      id: safeKey,
      email: `__sec__${safeKey}`,
      otp: String(nextCount),
      name: nextCount >= 5 ? 'lockout' : 'rate_limit',
      type: nextCount >= 5 ? 'otp_guard' : 'rate_limit',
      expiresAt,
      createdAt: new Date(now).toISOString()
    }, { onConflict: 'id' });

    if (nextCount >= 5) {
      await supabase.from('otp_verifications').delete().eq('id', cleanEmail);
      return {
        locked: true,
        remainingAttempts: 0,
        message: 'Too many wrong OTP attempts (5/5). For security, your OTP has been destroyed. Please wait 15 minutes before trying again.'
      };
    }

    const remaining = 5 - nextCount;
    return {
      locked: false,
      remainingAttempts: remaining,
      message: `Invalid 6-digit verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining before 15-minute lockout.`
    };
  } catch (_) {
    return { locked: false, message: 'Invalid 6-digit code. Please check and try again.' };
  }
}

async function fetchWithTimeout(url, options, timeoutMs = 10000) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(url, {
      ...options,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function dispatchOtpViaServerOrFallback({ cleanEmail, type, title, emailMessage }) {
  const endpoints = getClientEndpoints('/api/send-otp');
  let needLegacyBodyFallback = false;

  for (const ep of endpoints) {
    try {
      const timeoutMs = ep.startsWith('http') ? 8000 : 10000;
      const res = await fetchWithTimeout(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, type })
      }, timeoutMs);
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) continue;
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        return { success: true };
      }

      if (res.status === 429 || res.status === 404) {
        throw new Error(data.message || 'Unable to send verification code right now.');
      }

      if (res.status === 400 && data.message) {
        if (data.message.includes('OTP required')) {
          needLegacyBodyFallback = true;
          continue;
        }
        throw new Error(data.message);
      }

      // If local API middleware returned a structured JSON error, stop retrying identical/remote routes
      if (ep.startsWith('/api/') && data.message) {
        throw new Error(data.message);
      }
    } catch (err) {
      if (
        err.message?.includes('wait') ||
        err.message?.includes('Too many') ||
        err.message?.includes('No BattleHub account') ||
        err.message?.includes('Valid email') ||
        err.message?.includes('Email service') ||
        err.message?.includes('Failed to send')
      ) {
        throw err;
      }
    }
  }

  // Fallback path (when backend /api/send-otp is unreachable or unupdated)
  await checkSupabaseFallbackLockout(cleanEmail);

  if (type === 'reset') {
    const { data: userRecords, error: userLookupErr } = await supabase
      .from('users')
      .select('id, auth_id, email, full_name, ign')
      .ilike('email', cleanEmail);

    if (!userLookupErr && (!userRecords || userRecords.length === 0)) {
      throw new Error('No BattleHub account found with this email. Please check your email or create a new account.');
    }
  }

  try {
    const { data: existingOtp } = await supabase
      .from('otp_verifications')
      .select('createdAt')
      .eq('id', cleanEmail)
      .in('type', ['reset', 'verify'])
      .maybeSingle();

    if (existingOtp?.createdAt) {
      const elapsed = (Date.now() - new Date(existingOtp.createdAt).getTime()) / 1000;
      if (elapsed < 45) {
        const wait = Math.ceil(45 - elapsed);
        throw new Error(`Please wait ${wait} seconds before requesting a new code.`);
      }
    }
  } catch (cooldownErr) {
    if (cooldownErr.message?.includes('Please wait')) throw cooldownErr;
  }

  const otp = generateClientCsprngOtp();
  const expiresAt = Date.now() + 15 * 60 * 1000;

  await supabase
    .from('otp_verifications')
    .upsert({
      id: cleanEmail,
      email: cleanEmail,
      otp,
      type,
      name: 'Player',
      expiresAt,
      createdAt: new Date().toISOString()
    }, { onConflict: 'id' });

  if (needLegacyBodyFallback) {
    try {
      const res = await fetch('https://www.battlehubff.site/api/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, otp, type })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) return { success: true };
    } catch (_) {}
  }

  throw new Error('Unable to reach email verification server right now. Please try again.');
}

/**
 * 🔐 Request a 6-digit OTP for Password Reset
 */
export async function sendPasswordResetOtp(email) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (!cleanEmail) throw new Error('Please enter a valid email address.');

  return dispatchOtpViaServerOrFallback({
    cleanEmail,
    type: 'reset',
    title: 'Password Reset',
    emailMessage: 'We received a request to reset your BattleHub account password. Enter the 6-digit code below in the app to set a new password:'
  });
}

/**
 * 🔍 Verify entered 6-digit OTP (5-Attempt Lockout + 15-Min Cooldown)
 */
export async function verifyOtpCode(email, enteredOtp) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  const cleanOtp = String(enteredOtp || '').trim();

  if (!cleanEmail || cleanOtp.length !== 6 || !/^\d{6}$/.test(cleanOtp)) {
    return { valid: false, message: 'Please enter all 6 digits of the code.' };
  }

  // 1. Primary path: verify server-side via /api/verify-otp
  const endpoints = getClientEndpoints('/api/verify-otp');
  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, otp: cleanOtp })
      });
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) continue;
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.valid) {
        return { valid: true };
      }
      if (res.status === 400 || res.status === 429) {
        return {
          valid: false,
          locked: Boolean(data.locked),
          remainingAttempts: data.remainingAttempts,
          message: data.message || 'Invalid or expired 6-digit code.'
        };
      }
    } catch (_) {}
  }

  // 2. Fallback path: Supabase DB verification with identical 5-attempt lockout
  try {
    await checkSupabaseFallbackLockout(cleanEmail);
  } catch (lockErr) {
    return { valid: false, locked: true, message: lockErr.message };
  }

  const { data: record, error } = await supabase
    .from('otp_verifications')
    .select('*')
    .eq('id', cleanEmail)
    .in('type', ['reset', 'verify'])
    .maybeSingle();

  if (error || !record) {
    const failInfo = await recordSupabaseFallbackFailure(cleanEmail);
    return {
      valid: false,
      locked: failInfo.locked,
      remainingAttempts: failInfo.remainingAttempts,
      message: failInfo.locked ? failInfo.message : 'No OTP requested for this email or code expired. Please request a new code.'
    };
  }

  if (record.expiresAt && Date.now() > Number(record.expiresAt)) {
    return { valid: false, message: 'This code has expired. Please tap Resend Code to get a fresh code.' };
  }

  if (String(record.otp).trim() !== cleanOtp) {
    const failInfo = await recordSupabaseFallbackFailure(cleanEmail);
    return {
      valid: false,
      locked: failInfo.locked,
      remainingAttempts: failInfo.remainingAttempts,
      message: failInfo.message
    };
  }

  const safeKey = `guard:otp:${cleanEmail.replace(/[^a-z0-9@._:-]/g, '_')}`;
  try { await supabase.from('otp_verifications').delete().eq('id', safeKey); } catch (_) {}

  return { valid: true };
}

/**
 * 🚀 Complete Password Reset
 * Sets new password atomically across Supabase Auth, public.users, and Firebase Auth.
 * Works seamlessly on BOTH Localhost (web browser) AND Native Mobile App (Capacitor).
 */
export async function completePasswordReset(email, newPassword, otp = '') {
  const cleanEmail = String(email || '').toLowerCase().trim();
  const cleanPassword = String(newPassword || '');
  const cleanOtp = String(otp || '').trim();

  if (!cleanEmail) throw new Error('Email is required.');
  if (cleanPassword.length < 6) throw new Error('Password must be at least 6 characters long.');

  let resetSuccess = false;
  let lastErrorMsg = null;

  // 1. Primary path: Call the unified backend /api/reset-password endpoint
  const endpoints = getClientEndpoints('/api/reset-password');

  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          otp: cleanOtp,
          newPassword: cleanPassword
        })
      });

      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) continue;
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        resetSuccess = true;
        console.log('[authServices] Password reset succeeded via endpoint:', ep);
        break;
      } else if ((res.status === 400 || res.status === 429) && data.message) {
        throw new Error(data.message);
      } else if (data.message) {
        lastErrorMsg = data.message;
      }
    } catch (fErr) {
      if (
        fErr.message &&
        (fErr.message.includes('Invalid') ||
          fErr.message.includes('expired') ||
          fErr.message.includes('No active OTP') ||
          fErr.message.includes('No OTP') ||
          fErr.message.includes('Too many') ||
          fErr.message.includes('wait') ||
          fErr.message.includes('required'))
      ) {
        throw fErr;
      }
      console.warn(`[authServices] Endpoint ${ep} fetch notice:`, fErr.message);
    }
  }

  // 2. Direct Admin Fallback (Native APK via CapacitorHttp, Web Browser via /api/supabase-admin proxy)
  if (!resetSuccess) {
    const otpCheck = await verifyOtpCode(cleanEmail, cleanOtp);
    if (!otpCheck.valid) {
      throw new Error(otpCheck.message || lastErrorMsg || 'Invalid or expired 6-digit verification code.');
    }

    try {
      const { data: publicUsers } = await supabase
        .from('users')
        .select('id, auth_id, email, ign, full_name')
        .ilike('email', cleanEmail);

      const publicUser = Array.isArray(publicUsers)
        ? (publicUsers.find(u => u?.auth_id && UUID_REGEX.test(u.auth_id)) || publicUsers[0])
        : null;

      let authUserId = (publicUser?.auth_id && UUID_REGEX.test(publicUser.auth_id)) ? publicUser.auth_id : null;

      if (authUserId) {
        const { error: upErr } = await updateSupabaseUserAdmin(authUserId, {
          password: cleanPassword,
          email_confirm: true
        });
        if (!upErr) {
          resetSuccess = true;
          console.log('[authServices] Password reset succeeded via admin fallback for:', cleanEmail);
        } else {
          lastErrorMsg = upErr.message;
        }
      } else {
        const { data: newUser, error: crErr } = await createSupabaseUserAdmin({
          email: cleanEmail,
          password: cleanPassword,
          email_confirm: true,
          user_metadata: {
            full_name: publicUser?.full_name || publicUser?.ign || cleanEmail.split('@')[0]
          }
        });
        if (!crErr && (newUser?.id || newUser?.user?.id)) {
          resetSuccess = true;
          const newId = newUser?.id || newUser?.user?.id;
          await supabase.from('users').update({ auth_id: newId }).ilike('email', cleanEmail);
          console.log('[authServices] Password reset created auth user via admin fallback for:', cleanEmail);
        } else if (crErr) {
          lastErrorMsg = crErr.message;
        }
      }
    } catch (fallbackResetErr) {
      console.error('[authServices] Admin fallback reset error:', fallbackResetErr);
      lastErrorMsg = fallbackResetErr.message || lastErrorMsg;
    }
  }

  if (!resetSuccess) {
    throw new Error(lastErrorMsg || 'Failed to update password. Please check your verification code and try again.');
  }

  // Clean up OTP record from Supabase
  try {
    await supabase.from('otp_verifications').delete().eq('id', cleanEmail);
    await supabase.from('otp_verifications').delete().eq('email', cleanEmail);
  } catch (e) {}

  return { success: true, message: 'Password updated successfully!' };
}

/**
 * 📧 Send Email Verification OTP
 */
export async function sendEmailVerificationOtp(email) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (!cleanEmail) throw new Error('Please enter a valid email address.');

  return dispatchOtpViaServerOrFallback({
    cleanEmail,
    type: 'verify',
    title: 'Email Verification',
    emailMessage: 'Thank you for playing on BattleHub! Use the 6-digit verification code below to verify your email address:'
  });
}

/**
 * ✅ Confirm User Email with OTP (verified & confirmed server-side via /api/verify-email)
 */
export async function confirmEmailWithOtp(email, enteredOtp) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  const cleanOtp = String(enteredOtp || '').trim();
  if (!cleanEmail || !/^\d{6}$/.test(cleanOtp)) {
    throw new Error('Please enter all 6 digits of the code.');
  }

  const endpoints = getClientEndpoints('/api/verify-email');
  let lastError = null;
  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, otp: cleanOtp }),
      });
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) continue;
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return { success: true };
      }
      lastError = new Error(data.message || 'Verification failed.');
      if (res.status === 400 || res.status === 429 || res.status === 404) {
        throw lastError;
      }
    } catch (e) {
      if (e === lastError || e.message?.includes('Invalid') || e.message?.includes('expired') || e.message?.includes('Too many')) {
        throw e;
      }
      lastError = e;
    }
  }

  throw lastError || new Error('Failed to verify email right now. Please try again.');
}
