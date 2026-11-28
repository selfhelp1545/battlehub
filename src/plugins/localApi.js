// Local dev-only middleware plugin for Vite
// Handles /api/local/reset-password, /api/local/send-otp, and /api/local/verify-email
// using Firebase Admin SDK and AWS SES directly on localhost for BattleHub App

import dns from 'dns';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch (_) {}
import {
  getClientIp,
  generateSecureOtp,
  checkAndRecordOtpSendLimit,
  checkVerifyBurstLimit,
  recordWrongOtpAttempt,
  clearOtpAttempts,
  destroyOtpEverywhere,
} from '../../api/_rateLimiter.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Auto-load .env file into process.env for Node plugins and Vite middlewares
try {
  const envPath = resolve(__dirname, '../../.env');
  const envContent = readFileSync(envPath, 'utf8');
  envContent.split(/\r?\n/).forEach(line => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  });
} catch (e) {
  // .env optional
}

let db = null;
let authAdmin = null;
let FieldValue = null;
let sesClient = null;
let SendEmailCommand = null;
let GetSendQuotaCommand = null;
let supaAdmin = null;
let sesInitPromise = null;

async function getSupabaseAdmin() {
  if (supaAdmin) return supaAdmin;
  try {
    const { createClient } = await import('@supabase/supabase-js');
    const supaUrl = process.env.VITE_SUPABASE_URL || 'https://ldyipboiekatotlhmyxh.supabase.co';
    const supaServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_SERVICE_ROLE_KEY;
    supaAdmin = createClient(supaUrl, supaServiceKey);
    return supaAdmin;
  } catch (err) {
    console.error('[local-api] Supabase Admin init error:', err.message);
    return null;
  }
}

async function initSes() {
  if (sesClient && SendEmailCommand) return sesClient;
  if (sesInitPromise) return sesInitPromise;
  sesInitPromise = (async () => {
    try {
      const sesModule = await import('@aws-sdk/client-ses');
      const { SESClient } = sesModule;
      SendEmailCommand = sesModule.SendEmailCommand;
      GetSendQuotaCommand = sesModule.GetSendQuotaCommand;

      sesClient = new SESClient({
        region: process.env.AWS_REGION || 'us-east-1',
        credentials: {
          accessKeyId: process.env.AWS_SES_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SES_SECRET_ACCESS_KEY,
        },
        requestHandler: {
          requestTimeout: 12000,
          connectionTimeout: 5000,
        },
      });
      return sesClient;
    } catch (sesErr) {
      console.warn('[local-api] AWS SES not available:', sesErr.message);
      return null;
    }
  })();
  return sesInitPromise;
}

async function init() {
  await initSes();
  if (db) return;
  try {
    const { initializeApp, cert, getApps } = await import('firebase-admin/app');
    const firestoreModule = await import('firebase-admin/firestore');
    const { getFirestore } = firestoreModule;
    FieldValue = firestoreModule.FieldValue;
    const { getAuth } = await import('firebase-admin/auth');

    const serviceAccount = JSON.parse(
      readFileSync(resolve(__dirname, '../../serviceAccountKey.json'), 'utf8')
    );
    if (!getApps().length) {
      initializeApp({ credential: cert(serviceAccount) });
    }
    db = getFirestore();
    authAdmin = getAuth();
    console.log('[local-api] Firebase Admin initialized');
  } catch (err) {
    console.error('[local-api] Firebase Admin init failed:', err.message);
  }
}

// Helper to read POST body
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try { resolve(JSON.parse(body)); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function generateAppEmailHtml({ recipientName, otp, isReset }) {
  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>${isReset ? 'Password Reset Code' : 'Verify Your Email'}</title>
      <style>
        body {
          margin: 0;
          padding: 0;
          background-color: #0b0f14;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
          color: #f1f5f9;
        }
        .container {
          max-width: 520px;
          margin: 36px auto;
          background-color: #121820;
          border: 1px solid rgba(255, 255, 255, 0.08);
          border-radius: 20px;
          padding: 36px 28px;
          box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
        }
        .brand {
          text-align: center;
          margin-bottom: 24px;
        }
        .brand-img {
          width: 44px;
          height: auto;
          vertical-align: middle;
          margin-right: 8px;
          margin-top: -4px;
        }
        .brand-title {
          font-size: 30px;
          font-weight: 900;
          letter-spacing: normal;
          color: #ffffff;
          margin: 0;
          display: inline-block;
          vertical-align: middle;
        }
        .brand-title span {
          color: #f97316;
        }
        .badge {
          display: block;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 1px;
          color: #f97316;
          background-color: rgba(249, 115, 22, 0.12);
          border: 1px solid rgba(249, 115, 22, 0.3);
          border-radius: 999px;
          padding: 3px 10px;
          margin: 6px auto 0 auto;
          width: max-content;
        }
        .heading {
          font-size: 20px;
          font-weight: 700;
          color: #ffffff;
          margin: 20px 0 10px 0;
          text-align: center;
        }
        .greeting {
          font-size: 14px;
          color: #cbd5e1;
          margin-bottom: 12px;
        }
        .message {
          font-size: 14px;
          color: #94a3b8;
          line-height: 1.6;
          margin-bottom: 24px;
        }
        .otp-card {
          background-color: #0c1015;
          border: 2px solid #ea580c;
          border-radius: 16px;
          padding: 22px 14px;
          text-align: center;
          margin: 24px 0;
          box-shadow: 0 0 24px rgba(234, 88, 12, 0.2);
        }
        .otp-code {
          font-size: 38px;
          font-weight: 900;
          letter-spacing: 12px;
          color: #f97316;
          font-family: 'Courier New', Courier, monospace;
          margin-left: 12px;
        }
        .expiry-text {
          font-size: 12px;
          color: #64748b;
          text-align: center;
          margin-top: 8px;
        }
        .security-box {
          background-color: rgba(255, 255, 255, 0.03);
          border: 1px solid rgba(255, 255, 255, 0.07);
          border-radius: 12px;
          padding: 14px 16px;
          margin: 24px 0;
        }
        .security-title {
          font-size: 12px;
          font-weight: 700;
          color: #cbd5e1;
          margin-bottom: 4px;
        }
        .security-desc {
          font-size: 12px;
          color: #94a3b8;
          line-height: 1.5;
          margin: 0;
        }
        .footer {
          margin-top: 32px;
          padding-top: 20px;
          border-top: 1px solid rgba(255, 255, 255, 0.08);
          text-align: center;
        }
        .copyright {
          font-size: 11px;
          color: #64748b;
          margin: 6px 0 0 0;
        }
      </style>
    </head>
    <body>
      <div class="container">
        
        <div class="brand">
          <div>
            <img class="brand-img" src="https://www.battlehub.site/logo.png" alt="Logo">
            <div class="brand-title">Battle<span>Hub</span></div>
          </div>
          <div class="badge">OFFICIAL APP</div>
        </div>

        <h2 class="heading">${isReset ? 'Password Reset Verification' : 'Account Email Verification'}</h2>
        
        <p class="greeting">Hello <strong>${recipientName}</strong>,</p>
        
        <p class="message">
          ${isReset 
            ? 'We received a request to reset your password. Use the 6-digit verification code below to complete your password update:' 
            : 'Welcome to BattleHub! Use the 6-digit verification code below to activate your player account:'}
        </p>

        <div class="otp-card">
          <div class="otp-code">${otp}</div>
          <div class="expiry-text">Valid for <strong>10 minutes</strong></div>
        </div>

        <div class="security-box">
          <div class="security-title">🛡️ Security Notice</div>
          <p class="security-desc">
            Never share this verification code with anyone. BattleHub admins or organizers will NEVER ask for your OTP or password.
          </p>
        </div>

        <p class="message" style="font-size: 11px; margin-bottom: 0;">
          If you did not initiate this request, you can safely ignore this email.
        </p>

        <div class="footer">
          <div class="copyright">
            © ${new Date().getFullYear()} BattleHub Esports. All rights reserved.
          </div>
        </div>

      </div>
    </body>
    </html>
  `;
}

export default function localApiPlugin() {
  return {
    name: 'local-api-middleware',
    configureServer(server) {
      // Pre-warm SES & Supabase TLS connections at startup so first OTP click is fast
      initSes().then((c) => {
        if (c && GetSendQuotaCommand) c.send(new GetSendQuotaCommand({})).catch(() => {});
      }).catch(() => {});
      getSupabaseAdmin().then((a) => {
        if (a) Promise.resolve(a.from('otp_verifications').select('id').limit(1)).catch(() => {});
      }).catch(() => {});

      // ---- SEND OTP (Rate-Limited + Server-Generated CSPRNG OTP) ----
      const handleSendOtp = async (req, res) => {
        if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return; }
        if (req.method !== 'POST') {
          res.writeHead(405, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: 'Method not allowed' }));
          return;
        }

        try {
          const { email, name, type } = await readBody(req);
          const cleanEmail = String(email || '').toLowerCase().trim();
          if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Valid email is required.' }));
            return;
          }

          const [, admin] = await Promise.all([initSes(), getSupabaseAdmin()]);
          const clientIp = getClientIp(req);

          // Run rate-limit check & reset user lookup in parallel (defer rate-limit write so all rows upsert in 1 batch)
          const [limitResult, supaLookup] = await Promise.all([
            checkAndRecordOtpSendLimit({
              supabaseAdmin: admin,
              email: cleanEmail,
              ip: clientIp,
              deferPersist: true,
            }),
            type === 'reset' && admin
              ? admin
                  .from('users')
                  .select('id, email, ign, full_name')
                  .ilike('email', cleanEmail)
                  .limit(1)
              : Promise.resolve({ data: null }),
          ]);

          if (!limitResult.allowed) {
            const headers = { 'Content-Type': 'application/json' };
            if (limitResult.retryAfterSeconds) headers['Retry-After'] = String(limitResult.retryAfterSeconds);
            res.writeHead(429, headers);
            res.end(JSON.stringify({
              success: false,
              locked: Boolean(limitResult.locked),
              retryAfterSeconds: limitResult.retryAfterSeconds,
              message: limitResult.message,
            }));
            return;
          }

          const serverOtp = generateSecureOtp();
          let displayName = name || 'Player';

          // If reset, verify user exists in Supabase (Auth fallback / Firebase only if table lookup missed)
          if (type === 'reset') {
            let exists = false;
            const supaUsers = supaLookup?.data;
            if (Array.isArray(supaUsers) && supaUsers[0]) {
              exists = true;
              displayName = supaUsers[0].ign || supaUsers[0].full_name || displayName;
            }

            if (!exists && admin) {
              try {
                const { data: linkData } = await admin.auth.admin.generateLink({
                  type: 'recovery',
                  email: cleanEmail,
                });
                if (linkData?.user?.id) exists = true;
              } catch (_) {}
            }

            if (!exists) {
              await init();
              if (authAdmin) {
                try {
                  await authAdmin.getUserByEmail(cleanEmail);
                  exists = true;
                } catch (err) {}
              }
            }

            if (!exists) {
              res.writeHead(404, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: 'No BattleHub account found with this email address. Please sign up first.' }));
              return;
            }
          }

          // Save OTP + rate-limit counters in Supabase AND dispatch SES email in parallel
          const nowMs = Date.now();
          const otpRow = {
            id: cleanEmail,
            email: cleanEmail,
            otp: serverOtp,
            name: displayName,
            type: type || 'reset',
            expiresAt: nowMs + 15 * 60 * 1000,
            createdAt: new Date(nowMs).toISOString()
          };
          const rowsToSave = [otpRow, ...(limitResult.persistRows || [])];

          // Non-blocking legacy Firestore mirror (if already initialized)
          if (db && FieldValue) {
            db.collection('otp_verifications').doc(cleanEmail).set({
              email: cleanEmail,
              otp: serverOtp,
              name: displayName,
              type: type || 'reset',
              createdAt: FieldValue.serverTimestamp(),
              expiresAt: nowMs + 15 * 60 * 1000
            }).catch((dbErr) => {
              console.warn('[local-api] Firestore backup notice:', dbErr.message);
            });
          }

          if (!sesClient || !SendEmailCommand) {
            throw new Error('Email service unavailable.');
          }
          const isReset = (type || 'reset') === 'reset';
          const emailSubject = isReset
            ? `Your BattleHub Password Reset Code: ${serverOtp}`
            : `Your BattleHub Verification Code: ${serverOtp}`;
          const emailHtml = generateAppEmailHtml({
            recipientName: displayName,
            otp: serverOtp,
            isReset,
          });

          const sesCommand = new SendEmailCommand({
            Source: 'BattleHub <contact@battlehub.site>',
            Destination: {
              ToAddresses: [cleanEmail],
            },
            Message: {
              Subject: {
                Data: emailSubject,
                Charset: 'UTF-8',
              },
              Body: {
                Html: {
                  Data: emailHtml,
                  Charset: 'UTF-8',
                },
              },
            },
          });

          const [supaRes] = await Promise.all([
            admin
              ? admin.from('otp_verifications').upsert(rowsToSave, { onConflict: 'id' })
              : Promise.resolve({ error: null }),
            sesClient.send(sesCommand),
          ]);
          if (supaRes?.error) {
            throw new Error(supaRes.error.message || 'Failed to save verification code.');
          }
          console.log(`[local-api] ✅ SES Email sent directly to ${cleanEmail}`);

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, message: 'Verification code sent successfully.' }));

        } catch (err) {
          console.error('[local-api] Send OTP error:', err);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: err.message || 'Failed to send verification code.' }));
        }
      };

      server.middlewares.use('/api/local/send-otp', handleSendOtp);
      server.middlewares.use('/api/send-otp', handleSendOtp);

      // ---- VERIFY OTP (5 Wrong Attempts -> Destroy OTP + 15-Min Lockout) ----
      const handleVerifyOtp = async (req, res) => {
        if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return; }
        if (req.method !== 'POST') {
          res.writeHead(405, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ valid: false, message: 'Method not allowed' }));
          return;
        }

        try {
          const { email, otp } = await readBody(req);
          const cleanEmail = String(email || '').toLowerCase().trim();
          const cleanOtp = String(otp || '').trim();

          if (!cleanEmail || cleanOtp.length !== 6 || !/^\d{6}$/.test(cleanOtp)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ valid: false, message: 'Please enter a valid 6-digit verification code.' }));
            return;
          }

          await init();
          const admin = await getSupabaseAdmin();
          const clientIp = getClientIp(req);

          const burstCheck = await checkVerifyBurstLimit({ supabaseAdmin: admin, email: cleanEmail, ip: clientIp });
          if (!burstCheck.allowed) {
            const headers = { 'Content-Type': 'application/json' };
            if (burstCheck.retryAfterSeconds) headers['Retry-After'] = String(burstCheck.retryAfterSeconds);
            res.writeHead(429, headers);
            res.end(JSON.stringify({
              valid: false,
              locked: true,
              retryAfterSeconds: burstCheck.retryAfterSeconds,
              message: burstCheck.message,
            }));
            return;
          }

          let storedOtp = null;
          if (admin) {
            try {
              const { data: supaOtps } = await admin
                .from('otp_verifications')
                .select('*')
                .or(`email.ilike.${cleanEmail},id.eq.${cleanEmail}`)
                .in('type', ['reset', 'verify'])
                .order('expiresAt', { ascending: false })
                .limit(1);
              if (Array.isArray(supaOtps) && supaOtps[0]) storedOtp = supaOtps[0];
            } catch (_) {}
          }

          if (!storedOtp && db) {
            try {
              const snap = await db.collection('otp_verifications').doc(cleanEmail).get();
              if (snap.exists) storedOtp = snap.data();
            } catch (_) {}
          }

          if (!storedOtp) {
            const failInfo = await recordWrongOtpAttempt({ supabaseAdmin: admin, firestoreDb: db, email: cleanEmail, ip: clientIp });
            const headers = { 'Content-Type': 'application/json' };
            if (failInfo.retryAfterSeconds) headers['Retry-After'] = String(failInfo.retryAfterSeconds);
            res.writeHead(failInfo.locked ? 429 : 400, headers);
            res.end(JSON.stringify({
              valid: false,
              locked: failInfo.locked,
              remainingAttempts: failInfo.remainingAttempts,
              retryAfterSeconds: failInfo.retryAfterSeconds,
              message: failInfo.locked ? failInfo.message : 'No active OTP found or code has expired. Please request a new code.',
            }));
            return;
          }

          if (storedOtp.expiresAt && Date.now() > Number(storedOtp.expiresAt)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ valid: false, message: 'This code has expired. Please tap Resend Code to get a fresh code.' }));
            return;
          }

          if (String(storedOtp.otp).trim() !== cleanOtp) {
            const failInfo = await recordWrongOtpAttempt({ supabaseAdmin: admin, firestoreDb: db, email: cleanEmail, ip: clientIp });
            const headers = { 'Content-Type': 'application/json' };
            if (failInfo.retryAfterSeconds) headers['Retry-After'] = String(failInfo.retryAfterSeconds);
            res.writeHead(failInfo.locked ? 429 : 400, headers);
            res.end(JSON.stringify({
              valid: false,
              locked: failInfo.locked,
              remainingAttempts: failInfo.remainingAttempts,
              retryAfterSeconds: failInfo.retryAfterSeconds,
              message: failInfo.message,
            }));
            return;
          }

          await clearOtpAttempts({ supabaseAdmin: admin, email: cleanEmail });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ valid: true, message: 'Code verified!' }));
        } catch (err) {
          console.error('[local-api] Verify OTP error:', err);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ valid: false, message: err.message || 'Verification failed.' }));
        }
      };

      server.middlewares.use('/api/local/verify-otp', handleVerifyOtp);
      server.middlewares.use('/api/verify-otp', handleVerifyOtp);

      // ---- RESET PASSWORD ----
      const handleResetPassword = async (req, res) => {
        if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return; }
        if (req.method !== 'POST') {
          res.writeHead(405, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: 'Method not allowed' }));
          return;
        }

        try {
          const { email, otp, newPassword } = await readBody(req);

          if (!email || !otp || !newPassword) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Email, OTP, and new password are required.' }));
            return;
          }
          if (newPassword.length < 6) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Password must be at least 6 characters long.' }));
            return;
          }

          await init();
          const admin = await getSupabaseAdmin();
          const cleanEmail = String(email).toLowerCase().trim();
          const cleanOtp = String(otp).trim();
          const clientIp = getClientIp(req);
          const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

          const burstCheck = await checkVerifyBurstLimit({ supabaseAdmin: admin, email: cleanEmail, ip: clientIp });
          if (!burstCheck.allowed) {
            const headers = { 'Content-Type': 'application/json' };
            if (burstCheck.retryAfterSeconds) headers['Retry-After'] = String(burstCheck.retryAfterSeconds);
            res.writeHead(429, headers);
            res.end(JSON.stringify({
              success: false,
              locked: true,
              retryAfterSeconds: burstCheck.retryAfterSeconds,
              message: burstCheck.message,
            }));
            return;
          }

          let otpValid = false;
          let otpMismatch = false;

          // 1. Verify OTP from Supabase otp_verifications (exclude synthetic guard/rate_limit rows)
          try {
            if (admin) {
              const { data: supaOtps } = await admin
                .from('otp_verifications')
                .select('*')
                .or(`email.ilike.${cleanEmail},id.eq.${cleanEmail}`)
                .in('type', ['reset', 'verify'])
                .order('expiresAt', { ascending: false })
                .limit(1);
              const supaOtp = Array.isArray(supaOtps) ? supaOtps[0] : null;

              if (supaOtp) {
                if (supaOtp.expiresAt && Date.now() > Number(supaOtp.expiresAt)) {
                  res.writeHead(400, { 'Content-Type': 'application/json' });
                  res.end(JSON.stringify({ success: false, message: 'OTP has expired. Please request a new one.' }));
                  return;
                }
                if (String(supaOtp.otp).trim() !== cleanOtp) {
                  otpMismatch = true;
                } else {
                  otpValid = true;
                }
              }
            }
          } catch (supaOtpErr) {
            console.warn('[local-api] Supabase OTP check warning:', supaOtpErr.message);
          }

          // 2. Fallback: Verify OTP from Firestore
          let otpRef = null;
          if (!otpValid && !otpMismatch && db) {
            try {
              otpRef = db.collection('otp_verifications').doc(cleanEmail);
              const otpSnap = await otpRef.get();
              if (otpSnap.exists) {
                const otpData = otpSnap.data();
                if (otpData.expiresAt && Date.now() > Number(otpData.expiresAt)) {
                  res.writeHead(400, { 'Content-Type': 'application/json' });
                  res.end(JSON.stringify({ success: false, message: 'OTP has expired. Please request a new one.' }));
                  return;
                }
                if (String(otpData.otp).trim() !== cleanOtp) {
                  otpMismatch = true;
                } else {
                  otpValid = true;
                }
              }
            } catch (fsErr) {
              console.warn('[local-api] Firestore OTP check warning:', fsErr.message);
            }
          }

          if (otpMismatch || !otpValid) {
            const failInfo = await recordWrongOtpAttempt({ supabaseAdmin: admin, firestoreDb: db, email: cleanEmail, ip: clientIp });
            const headers = { 'Content-Type': 'application/json' };
            if (failInfo.retryAfterSeconds) headers['Retry-After'] = String(failInfo.retryAfterSeconds);
            res.writeHead(failInfo.locked ? 429 : 400, headers);
            res.end(JSON.stringify({
              success: false,
              locked: failInfo.locked,
              remainingAttempts: failInfo.remainingAttempts,
              retryAfterSeconds: failInfo.retryAfterSeconds,
              message: failInfo.locked
                ? failInfo.message
                : (otpMismatch ? failInfo.message : 'No OTP requested or verification code has expired.'),
            }));
            return;
          }

          let passwordUpdated = false;
          let hasSupabaseAdmin = false;
          let supabaseUpdated = false;

          // 3. Update password in Supabase Auth (Primary)
          try {
            const admin = await getSupabaseAdmin();
            if (admin) {
              hasSupabaseAdmin = true;
              let authUserId = null;
              const { data: publicUsers } = await admin
                .from('users')
                .select('id, auth_id, email, ign, full_name')
                .ilike('email', cleanEmail);
              const publicUser = Array.isArray(publicUsers)
                ? (publicUsers.find(u => u?.auth_id && UUID_REGEX.test(u.auth_id)) || publicUsers[0])
                : null;

              if (publicUser?.auth_id && UUID_REGEX.test(publicUser.auth_id)) {
                authUserId = publicUser.auth_id;
              }

              const resolveAuthIdByEmail = async () => {
                try {
                  const { data: linkData } = await admin.auth.admin.generateLink({
                    type: 'recovery',
                    email: cleanEmail
                  });
                  if (linkData?.user?.id && UUID_REGEX.test(linkData.user.id)) {
                    return linkData.user.id;
                  }
                } catch (linkErr) {
                  console.warn('[local-api] generateLink note:', linkErr.message);
                }
                return null;
              };

              // Reliable generateLink lookup if auth_id is not already a valid UUID
              if (!authUserId) {
                authUserId = await resolveAuthIdByEmail();
              }

              if (authUserId) {
                const { error: upErr } = await admin.auth.admin.updateUserById(authUserId, {
                  password: newPassword,
                  email_confirm: true
                });
                if (!upErr) {
                  supabaseUpdated = true;
                  passwordUpdated = true;
                  console.log('[local-api] ✅ Updated Supabase Auth password for:', cleanEmail, authUserId);
                } else {
                  console.warn('[local-api] Supabase updateUserById error (attempting recovery):', upErr.message);
                  const recoveredId = await resolveAuthIdByEmail();
                  if (recoveredId) {
                    authUserId = recoveredId;
                    const { error: retryErr } = await admin.auth.admin.updateUserById(authUserId, {
                      password: newPassword,
                      email_confirm: true
                    });
                    if (!retryErr) {
                      supabaseUpdated = true;
                      passwordUpdated = true;
                      console.log('[local-api] ✅ Recovered & updated Supabase Auth password for:', cleanEmail, authUserId);
                    } else {
                      console.warn('[local-api] Supabase retry updateUserById error:', retryErr.message);
                    }
                  } else {
                    // UUID in public.users was stale / not in auth.users -> create user in Supabase Auth
                    authUserId = null;
                  }
                }
              }

              if (!supabaseUpdated && !authUserId) {
                const { data: newUser, error: crErr } = await admin.auth.admin.createUser({
                  email: cleanEmail,
                  password: newPassword,
                  email_confirm: true,
                  user_metadata: {
                    full_name: publicUser?.full_name || publicUser?.ign || cleanEmail.split('@')[0]
                  }
                });
                if (!crErr && newUser?.user?.id) {
                  supabaseUpdated = true;
                  passwordUpdated = true;
                  authUserId = newUser.user.id;
                  console.log('[local-api] ✅ Created Supabase Auth user for:', cleanEmail, authUserId);
                } else if (crErr) {
                  console.warn('[local-api] Supabase createUser error:', crErr.message);
                }
              }

              // Sync canonical auth_id across all matching public.users rows (no email_verified column in DB)
              if (supabaseUpdated && authUserId) {
                try {
                  await admin.from('users').update({ auth_id: authUserId }).ilike('email', cleanEmail);
                } catch (syncErr) {
                  console.warn('[local-api] auth_id sync note:', syncErr.message);
                }
              }
            }
          } catch (supaErr) {
            console.warn('[local-api] Supabase Auth update warning:', supaErr.message);
          }

          // 4. Update password in Firebase Auth (Legacy sync)
          if (authAdmin) {
            try {
              const userRecord = await authAdmin.getUserByEmail(cleanEmail);
              if (userRecord?.uid) {
                await authAdmin.updateUser(userRecord.uid, { password: newPassword });
                passwordUpdated = true;
                console.log('[local-api] ✅ Updated Firebase Auth password for:', cleanEmail);
              }
            } catch (fbErr) {
              console.log('[local-api] Firebase update note:', fbErr.message);
            }
          }

          if (hasSupabaseAdmin && !supabaseUpdated) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              success: false,
              message: 'Could not update login password in authentication service. Please try again.'
            }));
            return;
          }

          if (!passwordUpdated) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'No BattleHub account found with this email address.' }));
            return;
          }

          // 5. Clean up OTP doc & brute-force attempt counters
          await destroyOtpEverywhere(admin, db, cleanEmail);
          await clearOtpAttempts({ supabaseAdmin: admin, email: cleanEmail });

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, message: 'Password updated successfully.' }));

        } catch (err) {
          console.error('[local-api] Reset password error:', err);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: err.message || 'Internal error during password reset.' }));
        }
      };

      server.middlewares.use('/api/local/reset-password', handleResetPassword);
      server.middlewares.use('/api/reset-password', handleResetPassword);

      // ---- MIGRATE USER (JIT) ----
      server.middlewares.use('/api/local/migrate-user', async (req, res) => {
        if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return; }
        if (req.method !== 'POST') {
          res.writeHead(405, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: 'Method not allowed' }));
          return;
        }

        try {
          const { email, password, fullName } = await readBody(req);
          if (!email || !password) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Email and password are required.' }));
            return;
          }

          const admin = await getSupabaseAdmin();
          if (!admin) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Supabase admin client unavailable.' }));
            return;
          }

          const cleanEmail = String(email).trim().toLowerCase();

          // 1. Check if user already in public.users or Supabase Auth
          const { data: existingPublicUsers } = await admin
            .from('users')
            .select('id, email, auth_id')
            .ilike('email', cleanEmail)
            .limit(10);
          const existingPublicUser = Array.isArray(existingPublicUsers)
            ? (existingPublicUsers.find(u => u?.auth_id && UUID_REGEX.test(u.auth_id)) || existingPublicUsers[0])
            : null;

          let authUserId = existingPublicUser?.auth_id || null;

          if (authUserId) {
            const { error: upErr } = await admin.auth.admin.updateUserById(authUserId, {
              password: password,
              email_confirm: true
            });
            if (upErr) {
              try {
                const { data: linkData } = await admin.auth.admin.generateLink({ type: 'recovery', email: cleanEmail });
                if (linkData?.user?.id) {
                  authUserId = linkData.user.id;
                  await admin.auth.admin.updateUserById(authUserId, { password: password, email_confirm: true });
                }
              } catch (e) {}
            }
          } else {
            const { data: newUser, error: createErr } = await admin.auth.admin.createUser({
              email: cleanEmail,
              password: password,
              email_confirm: true,
              user_metadata: {
                full_name: fullName || cleanEmail.split('@')[0],
                migrated_from: 'firebase'
              }
            });
            if (createErr) {
              if (createErr.message?.includes('already been registered') || createErr.status === 422) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, message: 'User already in Supabase Auth' }));
                return;
              }
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: createErr.message }));
              return;
            }
            authUserId = newUser?.user?.id;
          }

          if (authUserId) {
            await admin.from('users').update({ auth_id: authUserId }).ilike('email', cleanEmail);
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, message: 'User migrated to Supabase Auth successfully.' }));
        } catch (err) {
          console.error('[local-api] Migrate user error:', err);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: err.message || 'Internal server error.' }));
        }
      });

      // ---- VERIFY EMAIL ----
      server.middlewares.use('/api/local/verify-email', async (req, res) => {
        if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return; }
        if (req.method !== 'POST') {
          res.writeHead(405, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: 'Method not allowed' }));
          return;
        }

        try {
          const { email, otp } = await readBody(req);

          if (!email || !otp) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Email and OTP are required.' }));
            return;
          }

          await init();
          const cleanEmail = email.toLowerCase().trim();

          // Verify OTP from Firestore
          const otpRef = db.collection('otp_verifications').doc(cleanEmail);
          const otpSnap = await otpRef.get();

          if (otpSnap.exists) {
            const otpData = otpSnap.data();
            if (otpData.otp !== otp) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: 'Invalid verification code.' }));
              return;
            }
            if (Date.now() > otpData.expiresAt) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: 'OTP has expired. Please request a new one.' }));
              return;
            }
          } else {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'OTP has expired or not found.' }));
            return;
          }

          // Get user and update emailVerified
          let userRecord;
          try {
            userRecord = await authAdmin.getUserByEmail(cleanEmail);
          } catch (authErr) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'No user found with this email address.' }));
            return;
          }

          await authAdmin.updateUser(userRecord.uid, { emailVerified: true });

          // Clean up OTP doc
          try { await otpRef.delete(); } catch (e) { /* ignore */ }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, message: 'Email verified successfully.' }));

        } catch (err) {
          console.error('[local-api] Verify email error:', err);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: err.message || 'Internal error during email verification.' }));
        }
      });

      // ---- UNIFIED HARDENED API ADAPTER (Parity with Vercel Serverless /api/*) ----
      const mountApiHandler = (routePath, apiRelativeFile) => {
        server.middlewares.use(routePath, async (req, res) => {
          try {
            if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
              req.body = await readBody(req);
            }
            if (typeof res.status !== 'function') {
              res.status = (code) => { res.statusCode = code; return res; };
            }
            if (typeof res.json !== 'function') {
              res.json = (obj) => {
                if (!res.headersSent) res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(obj));
                return res;
              };
            }
            const absUrl = new URL(apiRelativeFile, import.meta.url).href;
            const mod = await import(absUrl);
            return await mod.default(req, res);
          } catch (err) {
            console.error(`[local-api] ${routePath} error:`, err);
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: err.message || 'Internal API error' }));
            }
          }
        });
      };

      mountApiHandler('/api/local/register', '../../api/register.js');
      mountApiHandler('/api/register', '../../api/register.js');
      mountApiHandler('/api/local/bunnyUploadUrl', '../../api/bunnyUploadUrl.js');
      mountApiHandler('/api/bunnyUploadUrl', '../../api/bunnyUploadUrl.js');
      mountApiHandler('/api/local/send-email', '../../api/sendEmail.js');
      mountApiHandler('/api/sendEmail', '../../api/sendEmail.js');
      mountApiHandler('/api/local/unregister-team', '../../api/unregisterTeam.js');
      mountApiHandler('/api/unregisterTeam', '../../api/unregisterTeam.js');
      mountApiHandler('/api/local/migrate-user', '../../api/migrate-user.js');
      mountApiHandler('/api/migrate-user', '../../api/migrate-user.js');
      mountApiHandler('/api/local/get-upload-url', '../../api/getUploadUrl.js');
      mountApiHandler('/api/get-upload-url', '../../api/getUploadUrl.js');
      mountApiHandler('/api/getUploadUrl', '../../api/getUploadUrl.js');
      mountApiHandler('/api/local/supabase-admin', '../../api/supabase-admin.js');
      mountApiHandler('/api/supabase-admin', '../../api/supabase-admin.js');
      mountApiHandler('/api/local/send-call-push', '../../api/sendPush.js');
      mountApiHandler('/api/send-call-push', '../../api/sendPush.js');
      mountApiHandler('/api/local/sendPush', '../../api/sendPush.js');
      mountApiHandler('/api/sendPush', '../../api/sendPush.js');

      console.log('[local-api] Hardened Local API middleware ready (shared Vercel /api/* handlers + fast OTP routes).');
    }
  };
}
