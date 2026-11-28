import crypto from 'crypto';

// In-memory fallback store (helps absorb rapid local bursts when Redis isn't attached)
const memStore = new Map();

const OTP_MAX_WRONG_ATTEMPTS = 5;
const OTP_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const SEND_COOLDOWN_MS = 45 * 1000; // 45 seconds between sends per email
const SEND_EMAIL_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const SEND_EMAIL_MAX = 5; // Max 5 OTP sends per email per 15 mins
const SEND_IP_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const SEND_IP_MAX = 10; // Max 10 OTP sends per IP per 15 mins
const VERIFY_IP_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const VERIFY_IP_MAX = 15; // Max 15 OTP verification attempts per IP per 15 mins
const IP_LOCKOUT_WRONG_THRESHOLD = 12; // 12 wrong OTP guesses from one IP locks IP for 15 mins

function cleanKey(val) {
  return String(val || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9@._:-]/g, '_');
}

export function getClientIp(req) {
  try {
    const xff = req?.headers?.['x-forwarded-for'];
    if (xff) {
      const first = String(xff).split(',')[0].trim();
      if (first) return first;
    }
    const realIp = req?.headers?.['x-real-ip'] || req?.headers?.['cf-connecting-ip'];
    if (realIp) return String(realIp).trim();
    const sockIp = req?.socket?.remoteAddress || req?.connection?.remoteAddress;
    if (sockIp) return String(sockIp).replace(/^::ffff:/, '').trim();
  } catch (_) {}
  return 'unknown';
}

export function generateSecureOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

export function formatWaitTime(ms) {
  const secs = Math.max(1, Math.ceil(ms / 1000));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const remSecs = secs % 60;
  return remSecs > 0 ? `${mins}m ${remSecs}s` : `${mins}m`;
}

// --- Optional Upstash Redis REST API client (zero dependencies) ---
function getUpstashConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    return { url: url.replace(/\/$/, ''), token };
  }
  return null;
}

async function upstashPipeline(commands) {
  const cfg = getUpstashConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(`${cfg.url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    console.warn('[rateLimiter] Upstash notice:', err.message);
    return null;
  }
}

async function incrRedisCounter(key, windowMs) {
  const res = await upstashPipeline([
    ['INCR', key],
    ['PTTL', key],
  ]);
  if (!res || !Array.isArray(res) || res.length < 2) return null;
  const count = Number(res[0]?.result || 1);
  let ttlMs = Number(res[1]?.result || -1);
  if (count === 1 || ttlMs <= 0) {
    await upstashPipeline([['PEXPIRE', key, String(windowMs)]]);
    ttlMs = windowMs;
  }
  return { count, ttlMs };
}

async function setRedisKey(key, value, ttlMs) {
  await upstashPipeline([['SET', key, String(value), 'PX', String(ttlMs)]]);
}

async function delRedisKey(key) {
  await upstashPipeline([['DEL', key]]);
}

// --- Persistent Supabase otp_verifications Store (uses reserved synthetic keys so real OTP queries never collide) ---
async function getStoreEntriesBatch(supabaseAdmin, keys) {
  const now = Date.now();
  const uniqueKeys = [...new Set((keys || []).filter(Boolean))];
  const result = new Map();
  if (uniqueKeys.length === 0) return result;

  const missingKeys = [];
  for (const key of uniqueKeys) {
    const mem = memStore.get(key);
    if (mem && mem.expiresAt > now) {
      result.set(key, mem);
    } else {
      if (mem) memStore.delete(key);
      missingKeys.push(key);
    }
  }

  if (missingKeys.length === 0) return result;

  // Check Upstash Redis in parallel if configured
  const afterRedisMissing = [];
  if (getUpstashConfig()) {
    const redisRes = await upstashPipeline(
      missingKeys.flatMap((k) => [['GET', `bh_rl:${k}`], ['PTTL', `bh_rl:${k}`]])
    );
    if (Array.isArray(redisRes) && redisRes.length >= missingKeys.length * 2) {
      for (let i = 0; i < missingKeys.length; i++) {
        const key = missingKeys[i];
        const rawVal = redisRes[i * 2]?.result;
        const ttlMs = Number(redisRes[i * 2 + 1]?.result || 0);
        if (rawVal != null && ttlMs > 0) {
          const entry = { count: Number(rawVal) || 0, expiresAt: now + ttlMs };
          memStore.set(key, entry);
          result.set(key, entry);
        } else {
          afterRedisMissing.push(key);
        }
      }
    } else {
      afterRedisMissing.push(...missingKeys);
    }
  } else {
    afterRedisMissing.push(...missingKeys);
  }

  // Single batched Postgres read for all remaining keys
  if (afterRedisMissing.length > 0 && supabaseAdmin) {
    try {
      const { data } = await supabaseAdmin
        .from('otp_verifications')
        .select('id, otp, expiresAt')
        .in('id', afterRedisMissing);

      const expiredIds = [];
      for (const row of data || []) {
        const expiresAt = Number(row.expiresAt || 0);
        if (expiresAt > now) {
          const entry = { count: Number(row.otp) || 0, expiresAt };
          memStore.set(row.id, entry);
          result.set(row.id, entry);
        } else {
          expiredIds.push(row.id);
        }
      }

      if (expiredIds.length > 0) {
        Promise.resolve(supabaseAdmin.from('otp_verifications').delete().in('id', expiredIds)).catch(() => {});
      }
    } catch (_) {}
  }

  return result;
}

async function getStoreEntry(supabaseAdmin, key) {
  const map = await getStoreEntriesBatch(supabaseAdmin, [key]);
  return map.get(key) || null;
}

function buildRateLimitRow(key, count, expiresAt, now) {
  return {
    id: key,
    email: `__sec__${key}`,
    otp: String(count),
    name: 'rate_limit',
    type: 'rate_limit',
    expiresAt,
    createdAt: new Date(now).toISOString(),
  };
}

async function incrementStoreEntry(supabaseAdmin, key, windowMs, fixedExpiry = null) {
  const now = Date.now();
  const existing = await getStoreEntry(supabaseAdmin, key);

  let nextCount = 1;
  let expiresAt = fixedExpiry || (now + windowMs);

  // Sync with Upstash Redis if configured
  const redisRes = await incrRedisCounter(`bh_rl:${key}`, windowMs);
  if (redisRes) {
    nextCount = redisRes.count;
    expiresAt = fixedExpiry || (now + redisRes.ttlMs);
  } else if (existing && existing.expiresAt > now) {
    nextCount = existing.count + 1;
    expiresAt = fixedExpiry || existing.expiresAt;
  }

  const entry = { count: nextCount, expiresAt };
  memStore.set(key, entry);

  if (supabaseAdmin) {
    try {
      await supabaseAdmin
        .from('otp_verifications')
        .upsert(buildRateLimitRow(key, nextCount, expiresAt, now), { onConflict: 'id' });
    } catch (_) {}
  }

  return entry;
}

async function lockStoreEntry(supabaseAdmin, key, lockDurationMs) {
  const now = Date.now();
  const expiresAt = now + lockDurationMs;
  const entry = { count: OTP_MAX_WRONG_ATTEMPTS, expiresAt, locked: true };
  memStore.set(key, entry);

  if (getUpstashConfig()) {
    await setRedisKey(`bh_rl:${key}`, OTP_MAX_WRONG_ATTEMPTS, lockDurationMs);
  }

  if (supabaseAdmin) {
    try {
      await supabaseAdmin.from('otp_verifications').upsert({
        id: key,
        email: `__sec__${key}`,
        otp: String(OTP_MAX_WRONG_ATTEMPTS),
        name: 'lockout',
        type: 'otp_guard',
        expiresAt,
        createdAt: new Date(now).toISOString(),
      }, { onConflict: 'id' });
    } catch (_) {}
  }

  return entry;
}

async function clearStoreEntry(supabaseAdmin, key) {
  memStore.delete(key);
  if (getUpstashConfig()) {
    await delRedisKey(`bh_rl:${key}`);
  }
  if (supabaseAdmin) {
    try {
      await supabaseAdmin.from('otp_verifications').delete().eq('id', key);
    } catch (_) {}
  }
}

export async function destroyOtpEverywhere(supabaseAdmin, firestoreDb, cleanEmail) {
  if (supabaseAdmin) {
    try {
      await supabaseAdmin
        .from('otp_verifications')
        .delete()
        .eq('id', cleanEmail);
    } catch (_) {}
    try {
      await supabaseAdmin
        .from('otp_verifications')
        .delete()
        .ilike('email', cleanEmail)
        .in('type', ['reset', 'verify']);
    } catch (_) {}
  }
  if (firestoreDb) {
    try {
      await firestoreDb.collection('otp_verifications').doc(cleanEmail).delete();
    } catch (_) {}
  }
}

/**
 * Checks whether an email or IP is currently locked out due to too many wrong OTP attempts.
 */
export async function checkOtpLockout({ supabaseAdmin, email, ip }) {
  const now = Date.now();
  const safeEmail = cleanKey(email);
  const safeIp = cleanKey(ip);
  const keys = [
    safeEmail ? `guard:otp:${safeEmail}` : null,
    safeIp && safeIp !== 'unknown' ? `guard:ip:${safeIp}` : null,
  ].filter(Boolean);

  const entries = await getStoreEntriesBatch(supabaseAdmin, keys);

  if (safeEmail) {
    const emailGuard = entries.get(`guard:otp:${safeEmail}`);
    if (emailGuard && emailGuard.count >= OTP_MAX_WRONG_ATTEMPTS && emailGuard.expiresAt > now) {
      const waitMs = emailGuard.expiresAt - now;
      return {
        locked: true,
        retryAfterSeconds: Math.ceil(waitMs / 1000),
        message: `Too many wrong OTP attempts. For your security, wait ${formatWaitTime(waitMs)} before trying again.`,
      };
    }
  }

  if (safeIp && safeIp !== 'unknown') {
    const ipGuard = entries.get(`guard:ip:${safeIp}`);
    if (ipGuard && ipGuard.count >= IP_LOCKOUT_WRONG_THRESHOLD && ipGuard.expiresAt > now) {
      const waitMs = ipGuard.expiresAt - now;
      return {
        locked: true,
        retryAfterSeconds: Math.ceil(waitMs / 1000),
        message: `Too many failed verification attempts from this network. Wait ${formatWaitTime(waitMs)}.`,
      };
    }
  }

  return { locked: false };
}

/**
 * Checks & records rate limits before sending an OTP email (per-IP & per-email).
 * Uses a single batched Supabase read and a single batched upsert (or returns persistRows when deferPersist=true).
 */
export async function checkAndRecordOtpSendLimit({ supabaseAdmin, email, ip, deferPersist = false }) {
  const now = Date.now();
  const safeEmail = cleanKey(email);
  const safeIp = cleanKey(ip);
  const hasIp = Boolean(safeIp && safeIp !== 'unknown');

  const emailGuardKey = `guard:otp:${safeEmail}`;
  const ipGuardKey = hasIp ? `guard:ip:${safeIp}` : null;
  const cooldownKey = `rl:send_cd:${safeEmail}`;
  const emailWindowKey = `rl:send_email:${safeEmail}`;
  const ipWindowKey = hasIp ? `rl:send_ip:${safeIp}` : null;

  const entries = await getStoreEntriesBatch(
    supabaseAdmin,
    [emailGuardKey, ipGuardKey, cooldownKey, emailWindowKey, ipWindowKey].filter(Boolean)
  );

  // 1. Check 15-min lockout first
  const emailGuard = entries.get(emailGuardKey);
  if (emailGuard && emailGuard.count >= OTP_MAX_WRONG_ATTEMPTS && emailGuard.expiresAt > now) {
    const waitMs = emailGuard.expiresAt - now;
    return {
      allowed: false,
      locked: true,
      retryAfterSeconds: Math.ceil(waitMs / 1000),
      message: `Too many wrong OTP attempts. For your security, wait ${formatWaitTime(waitMs)} before trying again.`,
    };
  }

  if (ipGuardKey) {
    const ipGuard = entries.get(ipGuardKey);
    if (ipGuard && ipGuard.count >= IP_LOCKOUT_WRONG_THRESHOLD && ipGuard.expiresAt > now) {
      const waitMs = ipGuard.expiresAt - now;
      return {
        allowed: false,
        locked: true,
        retryAfterSeconds: Math.ceil(waitMs / 1000),
        message: `Too many failed verification attempts from this network. Wait ${formatWaitTime(waitMs)}.`,
      };
    }
  }

  // 2. Check 45s per-email resend cooldown
  const cdEntry = entries.get(cooldownKey);
  if (cdEntry && cdEntry.expiresAt > now) {
    const waitMs = cdEntry.expiresAt - now;
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(waitMs / 1000),
      message: `Please wait ${Math.ceil(waitMs / 1000)} seconds before requesting a new code.`,
    };
  }

  // 3. Check max 5 sends per email per 15 mins
  const existingEmail = entries.get(emailWindowKey);
  if (existingEmail && existingEmail.count >= SEND_EMAIL_MAX && existingEmail.expiresAt > now) {
    const waitMs = existingEmail.expiresAt - now;
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(waitMs / 1000),
      message: `Too many OTP requests for this email (${SEND_EMAIL_MAX}/${SEND_EMAIL_MAX}). Please wait ${formatWaitTime(waitMs)}.`,
    };
  }

  // 4. Check max 10 sends per IP per 15 mins
  const existingIp = ipWindowKey ? entries.get(ipWindowKey) : null;
  if (ipWindowKey && existingIp && existingIp.count >= SEND_IP_MAX && existingIp.expiresAt > now) {
    const waitMs = existingIp.expiresAt - now;
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(waitMs / 1000),
      message: `Too many OTP requests from this network/IP. Please wait ${formatWaitTime(waitMs)}.`,
    };
  }

  // Record counters in memory + prepare single batched persistence payload
  const cdExp = now + SEND_COOLDOWN_MS;
  const emCount = (existingEmail && existingEmail.expiresAt > now) ? existingEmail.count + 1 : 1;
  const emExp = (existingEmail && existingEmail.expiresAt > now) ? existingEmail.expiresAt : (now + SEND_EMAIL_WINDOW_MS);

  memStore.set(cooldownKey, { count: 1, expiresAt: cdExp });
  memStore.set(emailWindowKey, { count: emCount, expiresAt: emExp });

  const persistRows = [
    buildRateLimitRow(cooldownKey, 1, cdExp, now),
    buildRateLimitRow(emailWindowKey, emCount, emExp, now),
  ];

  if (ipWindowKey) {
    const ipCount = (existingIp && existingIp.expiresAt > now) ? existingIp.count + 1 : 1;
    const ipExp = (existingIp && existingIp.expiresAt > now) ? existingIp.expiresAt : (now + SEND_IP_WINDOW_MS);
    memStore.set(ipWindowKey, { count: ipCount, expiresAt: ipExp });
    persistRows.push(buildRateLimitRow(ipWindowKey, ipCount, ipExp, now));
  }

  if (getUpstashConfig()) {
    const cmds = [
      ['SET', `bh_rl:${cooldownKey}`, '1', 'PX', String(SEND_COOLDOWN_MS)],
      ['SET', `bh_rl:${emailWindowKey}`, String(emCount), 'PX', String(Math.max(1000, emExp - now))],
    ];
    if (ipWindowKey) {
      const ipRow = persistRows[2];
      cmds.push(['SET', `bh_rl:${ipWindowKey}`, ipRow.otp, 'PX', String(Math.max(1000, ipRow.expiresAt - now))]);
    }
    await upstashPipeline(cmds);
  }

  if (!deferPersist && supabaseAdmin) {
    try {
      await supabaseAdmin.from('otp_verifications').upsert(persistRows, { onConflict: 'id' });
    } catch (_) {}
  }

  return { allowed: true, persistRows };
}

/**
 * Checks per-IP burst rate limit for OTP verification / password reset calls.
 */
export async function checkVerifyBurstLimit({ supabaseAdmin, email, ip }) {
  const now = Date.now();
  const safeEmail = cleanKey(email);
  const safeIp = cleanKey(ip);
  const hasIp = Boolean(safeIp && safeIp !== 'unknown');
  const ipBurstKey = hasIp ? `rl:verify_ip:${safeIp}` : null;

  const entries = await getStoreEntriesBatch(
    supabaseAdmin,
    [safeEmail ? `guard:otp:${safeEmail}` : null, hasIp ? `guard:ip:${safeIp}` : null, ipBurstKey].filter(Boolean)
  );

  if (safeEmail) {
    const emailGuard = entries.get(`guard:otp:${safeEmail}`);
    if (emailGuard && emailGuard.count >= OTP_MAX_WRONG_ATTEMPTS && emailGuard.expiresAt > now) {
      const waitMs = emailGuard.expiresAt - now;
      return {
        allowed: false,
        locked: true,
        retryAfterSeconds: Math.ceil(waitMs / 1000),
        message: `Too many wrong OTP attempts. For your security, wait ${formatWaitTime(waitMs)} before trying again.`,
      };
    }
  }

  if (hasIp) {
    const ipGuard = entries.get(`guard:ip:${safeIp}`);
    if (ipGuard && ipGuard.count >= IP_LOCKOUT_WRONG_THRESHOLD && ipGuard.expiresAt > now) {
      const waitMs = ipGuard.expiresAt - now;
      return {
        allowed: false,
        locked: true,
        retryAfterSeconds: Math.ceil(waitMs / 1000),
        message: `Too many failed verification attempts from this network. Wait ${formatWaitTime(waitMs)}.`,
      };
    }

    const prevBurst = entries.get(ipBurstKey);
    const nextCount = (prevBurst && prevBurst.expiresAt > now) ? prevBurst.count + 1 : 1;
    const expiresAt = (prevBurst && prevBurst.expiresAt > now) ? prevBurst.expiresAt : (now + VERIFY_IP_WINDOW_MS);
    memStore.set(ipBurstKey, { count: nextCount, expiresAt });

    if (supabaseAdmin) {
      Promise.resolve(
        supabaseAdmin.from('otp_verifications').upsert(buildRateLimitRow(ipBurstKey, nextCount, expiresAt, now), { onConflict: 'id' })
      ).catch(() => {});
    }

    if (nextCount > VERIFY_IP_MAX) {
      const waitMs = Math.max(1000, expiresAt - now);
      return {
        allowed: false,
        locked: true,
        retryAfterSeconds: Math.ceil(waitMs / 1000),
        message: `Too many verification attempts from this network. Please wait ${formatWaitTime(waitMs)}.`,
      };
    }
  }

  return { allowed: true };
}

/**
 * Records a wrong OTP attempt. On the 5th failed attempt:
 * 1. Immediately destroys the active OTP in Supabase & Firestore
 * 2. Locks the email for 15 minutes
 */
export async function recordWrongOtpAttempt({ supabaseAdmin, firestoreDb, email, ip }) {
  const safeEmail = cleanKey(email);
  const safeIp = cleanKey(ip);

  if (safeIp && safeIp !== 'unknown') {
    const ipEntry = await incrementStoreEntry(supabaseAdmin, `guard:ip:${safeIp}`, OTP_LOCKOUT_MS);
    if (ipEntry.count >= IP_LOCKOUT_WRONG_THRESHOLD) {
      await lockStoreEntry(supabaseAdmin, `guard:ip:${safeIp}`, OTP_LOCKOUT_MS);
    }
  }

  const guardKey = `guard:otp:${safeEmail}`;
  const entry = await incrementStoreEntry(supabaseAdmin, guardKey, OTP_LOCKOUT_MS);

  if (entry.count >= OTP_MAX_WRONG_ATTEMPTS) {
    await destroyOtpEverywhere(supabaseAdmin, firestoreDb, email);
    await lockStoreEntry(supabaseAdmin, guardKey, OTP_LOCKOUT_MS);
    return {
      locked: true,
      attempts: entry.count,
      remainingAttempts: 0,
      retryAfterSeconds: Math.ceil(OTP_LOCKOUT_MS / 1000),
      message: `Too many wrong OTP attempts (${OTP_MAX_WRONG_ATTEMPTS}/${OTP_MAX_WRONG_ATTEMPTS}). For security, your OTP has been destroyed. Please wait 15 minutes before trying again.`,
    };
  }

  const remaining = OTP_MAX_WRONG_ATTEMPTS - entry.count;
  return {
    locked: false,
    attempts: entry.count,
    remainingAttempts: remaining,
    message: `Invalid 6-digit verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining before 15-minute lockout.`,
  };
}

/**
 * Clears OTP lockout/attempt counter after successful verification/reset.
 */
export async function clearOtpAttempts({ supabaseAdmin, email }) {
  const safeEmail = cleanKey(email);
  if (safeEmail) {
    await clearStoreEntry(supabaseAdmin, `guard:otp:${safeEmail}`);
  }
}
