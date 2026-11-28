import dns from 'dns';
import { supabaseAdmin } from './supabaseAdmin.js';
import { applyCors } from './_authGuard.js';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch (_) {}
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import {
  getClientIp,
  generateSecureOtp,
  checkAndRecordOtpSendLimit,
} from './_rateLimiter.js';

const sesClient = new SESClient({
  region: process.env.AWS_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.AWS_SES_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SES_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY,
  },
});

function generateOtpEmailHtml({ recipientName, otp, isReset }) {
  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>${isReset ? 'Password Reset Code' : 'Verify Your Email'}</title>
    </head>
    <body style="margin:0;padding:0;background-color:#0b0f14;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f1f5f9;">
      <div style="max-width:520px;margin:36px auto;background-color:#121820;border:1px solid rgba(255,255,255,0.08);border-radius:20px;padding:36px 28px;box-shadow:0 16px 40px rgba(0,0,0,0.5);">
        <div style="text-align:center;margin-bottom:24px;">
          <h1 style="font-size:30px;font-weight:900;color:#ffffff;margin:0;display:inline-block;">Battle<span style="color:#f97316;">Hub</span></h1>
          <span style="display:block;font-size:10px;font-weight:700;letter-spacing:1px;color:#f97316;background-color:rgba(249,115,22,0.12);padding:4px 10px;border-radius:20px;margin:8px auto 0;width:fit-content;text-transform:uppercase;">
            ${isReset ? 'Security Alert' : 'Verification'}
          </span>
        </div>
        <div style="margin-bottom:28px;">
          <h2 style="font-size:20px;font-weight:800;color:#ffffff;margin:0 0 10px 0;">
            ${isReset ? 'Password Reset Code' : 'Verify Your Email'}
          </h2>
          <p style="font-size:14px;color:#94a3b8;line-height:1.6;margin:0 0 6px 0;">Hi <strong style="color:#f1f5f9;">${recipientName}</strong>,</p>
          <p style="font-size:14px;color:#94a3b8;line-height:1.6;margin:0;">
            ${isReset 
              ? 'We received a request to reset your BattleHub account password. Use the verification code below in the app to set a new password:'
              : 'Thank you for registering on BattleHub! Use the verification code below to verify your email address:'}
          </p>
        </div>
        <div style="text-align:center;background:linear-gradient(135deg,rgba(249,115,22,0.12) 0%,rgba(249,115,22,0.04) 100%);border:1.5px dashed rgba(249,115,22,0.5);border-radius:16px;padding:24px 16px;margin:28px 0;">
          <div style="font-size:11px;font-weight:700;letter-spacing:1.5px;color:#f97316;text-transform:uppercase;margin-bottom:8px;">Your 6-Digit Code</div>
          <div style="font-family:'Courier New',Courier,monospace;font-size:38px;font-weight:900;letter-spacing:10px;color:#ffffff;padding-left:10px;text-shadow:0 0 20px rgba(249,115,22,0.4);">${otp}</div>
          <div style="font-size:11px;color:#64748b;margin-top:8px;">Valid for 15 minutes. Never share this code.</div>
        </div>
        <div style="margin-top:32px;padding-top:20px;border-top:1px solid rgba(255,255,255,0.06);font-size:11px;color:#475569;text-align:center;line-height:1.6;">
          If you did not request this, please ignore this email.<br>
          © ${new Date().getFullYear()} BattleHub Esports. All rights reserved.
        </div>
      </div>
    </body>
    </html>
  `;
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
    const { email, name, type } = req.body || {};
    const cleanEmail = String(email || '').toLowerCase().trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: 'Valid email is required.' });
    }

    const clientIp = getClientIp(req);
    const [limitResult, supaLookup] = await Promise.all([
      checkAndRecordOtpSendLimit({
        supabaseAdmin,
        email: cleanEmail,
        ip: clientIp,
        deferPersist: true,
      }),
      type === 'reset'
        ? supabaseAdmin
            .from('users')
            .select('id, email, ign, full_name')
            .ilike('email', cleanEmail)
            .limit(1)
        : Promise.resolve({ data: null }),
    ]);

    if (!limitResult.allowed) {
      if (limitResult.retryAfterSeconds) {
        res.setHeader('Retry-After', String(limitResult.retryAfterSeconds));
      }
      return res.status(429).json({
        success: false,
        locked: Boolean(limitResult.locked),
        retryAfterSeconds: limitResult.retryAfterSeconds,
        message: limitResult.message,
      });
    }

    // Generate cryptographically secure 6-digit OTP on the server (never expose to client response)
    const serverOtp = generateSecureOtp();
    let displayName = name || 'Player';

    // If reset, verify user exists first
    if (type === 'reset') {
      const publicUsers = supaLookup?.data;
      const publicUser = Array.isArray(publicUsers) ? publicUsers[0] : null;
      let userExists = Boolean(publicUser);
      if (publicUser) {
        displayName = publicUser.ign || publicUser.full_name || displayName;
      }

      if (!userExists) {
        try {
          const { data: linkData } = await supabaseAdmin.auth.admin.generateLink({
            type: 'recovery',
            email: cleanEmail,
          });
          if (linkData?.user?.id) userExists = true;
        } catch (_) {}
      }

      if (!userExists) {
        return res.status(404).json({ success: false, message: 'No BattleHub account found with this email address. Please sign up first.' });
      }
    }

    // Save OTP + batched rate-limit counters in Supabase AND dispatch SES email in parallel
    const nowMs = Date.now();
    const otpRow = {
      id: cleanEmail,
      email: cleanEmail,
      otp: serverOtp,
      name: displayName,
      type: type || 'reset',
      expiresAt: nowMs + 15 * 60 * 1000,
      createdAt: new Date(nowMs).toISOString(),
    };

    const isReset = (type || 'reset') === 'reset';
    const emailSubject = isReset
      ? `Your BattleHub Password Reset Code: ${serverOtp}`
      : `Your BattleHub Verification Code: ${serverOtp}`;
    const emailHtml = generateOtpEmailHtml({
      recipientName: displayName,
      otp: serverOtp,
      isReset,
    });

    const sesCommand = new SendEmailCommand({
      Source: 'BattleHub <contact@battlehub.site>',
      Destination: { ToAddresses: [cleanEmail] },
      Message: {
        Subject: { Data: emailSubject, Charset: 'UTF-8' },
        Body: { Html: { Data: emailHtml, Charset: 'UTF-8' } },
      },
    });

    const [supaRes] = await Promise.all([
      supabaseAdmin.from('otp_verifications').upsert([otpRow, ...(limitResult.persistRows || [])], { onConflict: 'id' }),
      sesClient.send(sesCommand),
    ]);
    if (supaRes?.error) {
      throw new Error(supaRes.error.message || 'Failed to save verification code.');
    }
    return res.status(200).json({ success: true, message: 'Verification code sent successfully.' });
  } catch (err) {
    console.error('[send-otp] Error:', err);
    return res.status(500).json({ success: false, message: err.message || 'Failed to send verification code.' });
  }
}
