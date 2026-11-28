import { supabaseAdmin } from './supabaseAdmin.js';
import { applyCors } from './_authGuard.js';
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'fs';
import path from 'path';
import {
  getClientIp,
  checkVerifyBurstLimit,
  recordWrongOtpAttempt,
  clearOtpAttempts,
} from './_rateLimiter.js';

function getServiceAccount() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    } catch (_) {}
  }
  const filePath = path.resolve(process.cwd(), 'serviceAccountKey.json');
  if (fs.existsSync(filePath)) {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  }
  return null;
}

function getFirestoreSafe() {
  try {
    if (getApps().length === 0) {
      const sa = getServiceAccount();
      if (sa) initializeApp({ credential: cert(sa) });
      else initializeApp();
    }
    return getFirestore();
  } catch (_) {
    return null;
  }
}

export default async function handler(req, res) {
  applyCors(req, res, { methods: 'OPTIONS,POST' });

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ valid: false, message: 'Method not allowed' });
  }

  try {
    const { email, otp } = req.body || {};
    const cleanEmail = String(email || '').toLowerCase().trim();
    const cleanOtp = String(otp || '').trim();
    const clientIp = getClientIp(req);

    if (!cleanEmail || cleanOtp.length !== 6 || !/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({ valid: false, message: 'Please enter a valid 6-digit verification code.' });
    }

    const burstCheck = await checkVerifyBurstLimit({ supabaseAdmin, email: cleanEmail, ip: clientIp });
    if (!burstCheck.allowed) {
      if (burstCheck.retryAfterSeconds) res.setHeader('Retry-After', String(burstCheck.retryAfterSeconds));
      return res.status(429).json({
        valid: false,
        locked: true,
        retryAfterSeconds: burstCheck.retryAfterSeconds,
        message: burstCheck.message,
      });
    }

    const db = getFirestoreSafe();
    let storedOtp = null;

    // 1. Check Supabase otp_verifications
    try {
      const { data: supaOtps } = await supabaseAdmin
        .from('otp_verifications')
        .select('*')
        .or(`email.ilike.${cleanEmail},id.eq.${cleanEmail}`)
        .in('type', ['reset', 'verify'])
        .order('expiresAt', { ascending: false })
        .limit(1);

      if (Array.isArray(supaOtps) && supaOtps[0]) {
        storedOtp = supaOtps[0];
      }
    } catch (_) {}

    // 2. Fallback to Firestore
    if (!storedOtp && db) {
      try {
        const snap = await db.collection('otp_verifications').doc(cleanEmail).get();
        if (snap.exists) {
          storedOtp = snap.data();
        }
      } catch (_) {}
    }

    if (!storedOtp) {
      const failInfo = await recordWrongOtpAttempt({ supabaseAdmin, firestoreDb: db, email: cleanEmail, ip: clientIp });
      return res.status(failInfo.locked ? 429 : 400).json({
        valid: false,
        locked: failInfo.locked,
        remainingAttempts: failInfo.remainingAttempts,
        retryAfterSeconds: failInfo.retryAfterSeconds,
        message: failInfo.locked
          ? failInfo.message
          : 'No active OTP found or code has expired. Please request a new code.',
      });
    }

    if (storedOtp.expiresAt && Date.now() > Number(storedOtp.expiresAt)) {
      return res.status(400).json({
        valid: false,
        message: 'This code has expired. Please tap Resend Code to get a fresh code.',
      });
    }

    if (String(storedOtp.otp).trim() !== cleanOtp) {
      const failInfo = await recordWrongOtpAttempt({ supabaseAdmin, firestoreDb: db, email: cleanEmail, ip: clientIp });
      if (failInfo.retryAfterSeconds) res.setHeader('Retry-After', String(failInfo.retryAfterSeconds));
      return res.status(failInfo.locked ? 429 : 400).json({
        valid: false,
        locked: failInfo.locked,
        remainingAttempts: failInfo.remainingAttempts,
        retryAfterSeconds: failInfo.retryAfterSeconds,
        message: failInfo.message,
      });
    }

    // Valid OTP! Clear failed attempt counters while leaving OTP intact for Step 3 password reset submission.
    await clearOtpAttempts({ supabaseAdmin, email: cleanEmail });
    return res.status(200).json({ valid: true, message: 'Code verified!' });
  } catch (err) {
    console.error('[verify-otp] Unexpected error:', err);
    return res.status(500).json({ valid: false, message: err.message || 'Verification failed.' });
  }
}
