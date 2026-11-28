import { supabaseAdmin } from './supabaseAdmin.js';
import { applyCors } from './_authGuard.js';
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'fs';
import path from 'path';
import {
  getClientIp,
  checkVerifyBurstLimit,
  recordWrongOtpAttempt,
  clearOtpAttempts,
  destroyOtpEverywhere,
} from './_rateLimiter.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getServiceAccount() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    } catch (e) {}
  }
  const filePath = path.resolve(process.cwd(), 'serviceAccountKey.json');
  if (fs.existsSync(filePath)) {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  }
  return null;
}

function initAdmin() {
  try {
    if (getApps().length === 0) {
      const sa = getServiceAccount();
      if (sa) {
        initializeApp({ credential: cert(sa) });
      } else {
        initializeApp();
      }
    }
    return {
      auth: getAuth(),
      db: getFirestore(),
    };
  } catch (e) {
    console.warn('[reset-password] Firebase Admin init error:', e.message);
    return { auth: null, db: null };
  }
}

export default async function handler(req, res) {
  applyCors(req, res, { methods: 'OPTIONS,POST' });

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const { email, otp, newPassword } = req.body || {};

    if (!email || !otp || !newPassword) {
      return res.status(400).json({ success: false, message: 'Email, OTP, and new password are required.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters long.' });
    }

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

    const { auth, db } = initAdmin();
    let otpValid = false;
    let otpMismatch = false;

    // 1. Check Supabase otp_verifications table first (exclude synthetic guard/rate_limit rows)
    try {
      const { data: supaOtps } = await supabaseAdmin
        .from('otp_verifications')
        .select('*')
        .or(`email.ilike.${cleanEmail},id.eq.${cleanEmail}`)
        .in('type', ['reset', 'verify'])
        .order('expiresAt', { ascending: false })
        .limit(1);
      const supaOtp = Array.isArray(supaOtps) ? supaOtps[0] : null;

      if (supaOtp) {
        if (supaOtp.expiresAt && Date.now() > Number(supaOtp.expiresAt)) {
          return res.status(400).json({ success: false, message: 'OTP has expired. Please request a new one.' });
        }
        if (String(supaOtp.otp).trim() !== cleanOtp) {
          otpMismatch = true;
        } else {
          otpValid = true;
        }
      }
    } catch (supaOtpErr) {
      console.warn('[reset-password] Supabase OTP check warning:', supaOtpErr.message);
    }

    // 2. Fallback: Check Firestore otp_verifications collection
    let otpRef = null;
    if (!otpValid && !otpMismatch && db) {
      try {
        otpRef = db.collection('otp_verifications').doc(cleanEmail);
        const otpSnap = await otpRef.get();
        if (otpSnap.exists) {
          const otpData = otpSnap.data();
          if (otpData.expiresAt && Date.now() > Number(otpData.expiresAt)) {
            return res.status(400).json({ success: false, message: 'OTP has expired. Please request a new one.' });
          }
          if (String(otpData.otp).trim() !== cleanOtp) {
            otpMismatch = true;
          } else {
            otpValid = true;
          }
        }
      } catch (fsErr) {
        console.warn('[reset-password] Firestore OTP check warning:', fsErr.message);
      }
    }

    if (otpMismatch || !otpValid) {
      const failInfo = await recordWrongOtpAttempt({ supabaseAdmin, firestoreDb: db, email: cleanEmail, ip: clientIp });
      if (failInfo.retryAfterSeconds) res.setHeader('Retry-After', String(failInfo.retryAfterSeconds));
      return res.status(failInfo.locked ? 429 : 400).json({
        success: false,
        locked: failInfo.locked,
        remainingAttempts: failInfo.remainingAttempts,
        retryAfterSeconds: failInfo.retryAfterSeconds,
        message: failInfo.locked
          ? failInfo.message
          : (otpMismatch ? failInfo.message : `No active OTP requested or verification code has expired.`),
      });
    }

    let passwordUpdated = false;
    let supabaseUpdated = false;

    // 3. Lookup all matching user rows in public.users (handles duplicate email rows safely)
    const { data: publicUsers } = await supabaseAdmin
      .from('users')
      .select('id, auth_id, email, ign, full_name')
      .ilike('email', cleanEmail);
    const publicUser = Array.isArray(publicUsers)
      ? (publicUsers.find(u => u?.auth_id && UUID_REGEX.test(u.auth_id)) || publicUsers[0])
      : null;

    let authUserId = (publicUser?.auth_id && UUID_REGEX.test(publicUser.auth_id))
      ? publicUser.auth_id
      : null;

    const resolveAuthIdByEmail = async () => {
      try {
        const { data: linkData } = await supabaseAdmin.auth.admin.generateLink({
          type: 'recovery',
          email: cleanEmail
        });
        if (linkData?.user?.id && UUID_REGEX.test(linkData.user.id)) {
          return linkData.user.id;
        }
      } catch (linkErr) {
        console.warn('[reset-password] generateLink lookup note:', linkErr.message);
      }
      return null;
    };

    // 4. Reliable Supabase Auth lookup via generateLink if public.users had no valid auth_id
    if (!authUserId) {
      authUserId = await resolveAuthIdByEmail();
    }

    // 5. Update in Supabase Auth (with stale-UUID recovery), or createUser if missing
    if (authUserId) {
      const { error: supaUpErr } = await supabaseAdmin.auth.admin.updateUserById(authUserId, {
        password: newPassword,
        email_confirm: true
      });
      if (!supaUpErr) {
        supabaseUpdated = true;
        passwordUpdated = true;
        console.log('[reset-password] ✅ Updated Supabase Auth password for:', cleanEmail, authUserId);
      } else {
        console.warn('[reset-password] Supabase updateUserById error (attempting recovery):', supaUpErr.message);
        const recoveredId = await resolveAuthIdByEmail();
        if (recoveredId) {
          authUserId = recoveredId;
          const { error: retryErr } = await supabaseAdmin.auth.admin.updateUserById(authUserId, {
            password: newPassword,
            email_confirm: true
          });
          if (!retryErr) {
            supabaseUpdated = true;
            passwordUpdated = true;
            console.log('[reset-password] ✅ Recovered & updated Supabase Auth password for:', cleanEmail, authUserId);
          } else {
            console.warn('[reset-password] Retry updateUserById error:', retryErr.message);
          }
        } else {
          // UUID in public.users does not exist in auth.users -> fall through to createUser
          authUserId = null;
        }
      }
    }

    if (!supabaseUpdated && !authUserId) {
      const { data: newUser, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email: cleanEmail,
        password: newPassword,
        email_confirm: true,
        user_metadata: {
          full_name: publicUser?.full_name || publicUser?.ign || cleanEmail.split('@')[0]
        }
      });
      if (!createErr && newUser?.user?.id) {
        supabaseUpdated = true;
        passwordUpdated = true;
        authUserId = newUser.user.id;
        console.log('[reset-password] ✅ Created Supabase Auth user with new password:', cleanEmail, authUserId);
      } else if (createErr) {
        console.warn('[reset-password] Supabase createUser error:', createErr.message);
      }
    }

    // 6. Sync canonical auth_id across all matching public.users rows
    if (supabaseUpdated && authUserId) {
      try {
        await supabaseAdmin.from('users').update({ auth_id: authUserId }).ilike('email', cleanEmail);
      } catch (syncErr) {
        console.warn('[reset-password] auth_id sync note:', syncErr.message);
      }
    }

    // 7. Update password in Firebase Auth (Legacy sync - best effort)
    if (auth) {
      try {
        const userRecord = await auth.getUserByEmail(cleanEmail);
        if (userRecord?.uid) {
          await auth.updateUser(userRecord.uid, { password: newPassword });
          passwordUpdated = true;
          console.log('[reset-password] ✅ Updated Firebase Auth password for:', cleanEmail);
        }
      } catch (fbErr) {
        console.log('[reset-password] Firebase update note:', fbErr.message);
      }
    }

    if (supabaseAdmin && !supabaseUpdated) {
      return res.status(500).json({
        success: false,
        message: 'Could not update login password in authentication service. Please try again.'
      });
    }

    if (!passwordUpdated) {
      return res.status(404).json({ success: false, message: 'Could not update password. Account not found.' });
    }

    // 8. Clean up OTP records and brute-force counters
    await destroyOtpEverywhere(supabaseAdmin, db, cleanEmail);
    await clearOtpAttempts({ supabaseAdmin, email: cleanEmail });

    // 9. Best-effort server-side Password Changed security email via AWS SES
    try {
      const sesAccess = process.env.AWS_SES_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID;
      const sesSecret = process.env.AWS_SES_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY;
      if (sesAccess && sesSecret) {
        const ses = new SESClient({
          region: process.env.AWS_REGION || 'us-east-1',
          credentials: { accessKeyId: sesAccess, secretAccessKey: sesSecret },
        });
        const displayName = publicUser?.ign || publicUser?.full_name || 'Player';
        await ses.send(new SendEmailCommand({
          Source: process.env.AWS_SES_SENDER || 'BattleHub <contact@battlehub.site>',
          Destination: { ToAddresses: [cleanEmail] },
          Message: {
            Subject: { Data: 'Security Alert: Your BattleHub Password Was Changed', Charset: 'UTF-8' },
            Body: {
              Html: {
                Data: `<p>Hi ${displayName},</p><p>Your BattleHub account password was just changed. If you did not perform this change, please contact support immediately at helpbattlehub@gmail.com.</p>`,
                Charset: 'UTF-8',
              },
              Text: {
                Data: `Hi ${displayName}, your BattleHub account password was just changed. If you did not perform this change, contact helpbattlehub@gmail.com immediately.`,
                Charset: 'UTF-8',
              },
            },
          },
        })).catch(() => {});
      }
    } catch (_) {}

    return res.status(200).json({
      success: true,
      message: 'Password has been reset successfully. Please login with your new password.'
    });
  } catch (err) {
    console.error('[reset-password] Unexpected error:', err);
    return res.status(500).json({ success: false, message: err.message || 'Internal server error' });
  }
}
