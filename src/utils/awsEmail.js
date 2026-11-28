import { Capacitor } from '@capacitor/core';
import { supabase } from '@/lib/supabaseClient';

function getEmailEndpoints() {
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    return ['https://www.battlehubff.site/api/sendEmail', 'https://battlehub-ten.vercel.app/api/sendEmail'];
  }
  return ['/api/sendEmail', '/api/local/send-email', 'https://www.battlehubff.site/api/sendEmail'];
}

/**
 * Send transactional email securely via authenticated backend AWS SES API
 * (Zero AWS SES credentials stored in client/APK bundles)
 */
export const sendAwsEmail = async ({ to_email, to_name, subject, htmlContent, textContent }) => {
  if (!to_email) throw new Error('Recipient email is required');

  const plainText = textContent || htmlContent.replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim();
  const { data: sessData } = await supabase.auth.getSession().catch(() => ({ data: null }));
  const token = sessData?.session?.access_token;
  if (!token) {
    console.warn('[AWS SES] Skipped transactional email: no active user session');
    return { success: false, skipped: true };
  }

  let lastErr = null;
  for (const ep of getEmailEndpoints()) {
    try {
      const res = await fetch(ep, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          to: to_email.trim(),
          to_name,
          subject,
          html: htmlContent,
          text: plainText,
        }),
      });
      if (res.ok) {
        const result = await res.json().catch(() => ({}));
        if (result.success) return { success: true, messageId: result.messageId };
      } else {
        const errJson = await res.json().catch(() => ({}));
        lastErr = new Error(errJson.message || errJson.error || `Email API error (${res.status})`);
        if (res.status === 401 || res.status === 403 || res.status === 400) break;
      }
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Failed to send email via AWS SES');
};

const formatIST = (date = new Date()) => {
  try {
    return new Date(date).toLocaleString('en-US', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }) + ' IST';
  } catch {
    return new Date().toISOString();
  }
};

/**
 * 🔐 Helper: Send OTP Code Email (Simple Clean Minimalist)
 */
export const sendOtpEmail = async ({ to_email, otp, title = 'Password Reset', message = 'Use the verification code below to complete your verification:' }) => {
  const subject = `Your BattleHub verification code: ${otp}`;
  const year = new Date().getFullYear();

  const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="margin: 0; padding: 24px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937; line-height: 1.6; background-color: #ffffff;">
      <div style="max-width: 500px; margin: 0 auto;">
        <div style="font-size: 22px; font-weight: 800; color: #111827; margin-bottom: 24px; letter-spacing: 0.5px;">
          Battle<span style="color: #f97316;">Hub</span>
        </div>
        
        <p style="font-size: 15px; margin: 0 0 16px 0; color: #374151;">
          ${message}
        </p>
        
        <div style="font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #f97316; font-family: monospace; margin: 24px 0;">
          ${otp}
        </div>
        
        <p style="font-size: 13px; color: #6b7280; margin: 0 0 24px 0;">
          This code is valid for 15 minutes. Never share this code with anyone.
        </p>
        
        <div style="margin-top: 32px; padding-top: 20px; border-top: 1px solid #e5e7eb; font-size: 12px; color: #9ca3af;">
          © ${year} BattleHub • <a href="mailto:contact@battlehub.site" style="color: #6b7280; text-decoration: none;">contact@battlehub.site</a>
        </div>
      </div>
    </body>
    </html>
  `;

  return sendAwsEmail({ to_email, to_name: 'Player', subject, htmlContent });
};

/**
 * 🎮 1. Welcome / Account Confirmation Email (Simple & Professional, No Boxes)
 */
export const sendWelcomeEmail = async ({ to_email, user_name, unique_id, created_at }) => {
  const cleanName = user_name || 'Player';
  const cleanUid = unique_id || 'BH-MEMBER';
  const timeFormatted = created_at ? formatIST(created_at) : formatIST();
  const year = new Date().getFullYear();

  const subject = `Your BattleHub account is ready`;
  const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="margin: 0; padding: 28px 20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937; line-height: 1.6; background-color: #ffffff;">
      <div style="max-width: 520px; margin: 0 auto;">
        
        <!-- Brand -->
        <div style="font-size: 22px; font-weight: 800; color: #111827; margin-bottom: 24px; letter-spacing: 0.5px;">
          Battle<span style="color: #f97316;">Hub</span>
        </div>

        <h2 style="font-size: 17px; font-weight: 700; color: #111827; margin: 0 0 14px 0;">
          Hello ${cleanName},
        </h2>

        <p style="font-size: 14px; color: #374151; margin: 0 0 18px 0; line-height: 1.6;">
          Your BattleHub account has been created successfully. Below is your official account identifier:
        </p>

        <!-- Clean Details (Flat, No Boxes) -->
        <div style="margin: 20px 0; line-height: 1.9; font-size: 14px; color: #374151;">
          <div><strong>In-Game Name (IGN):</strong> ${cleanName}</div>
          <div><strong>BattleHub UID:</strong> <span style="font-family: monospace; font-weight: 700; color: #f97316;">${cleanUid}</span></div>
          <div><strong>Registered Email:</strong> ${to_email}</div>
          <div><strong>Created At:</strong> ${timeFormatted}</div>
        </div>

        <p style="font-size: 14px; color: #374151; margin: 20px 0 24px 0; line-height: 1.6;">
          You can now access your profile, squad lobbies, and matches directly inside the application.
        </p>

        <p style="font-size: 13px; color: #6b7280; margin: 0 0 24px 0; line-height: 1.5;">
          <strong>Security Notice:</strong> Keep your credentials safe. BattleHub support staff will never ask for your password or one-time verification code.
        </p>

        <!-- Clean Minimal Footer -->
        <div style="margin-top: 32px; padding-top: 18px; border-top: 1px solid #e5e7eb; font-size: 12px; color: #9ca3af;">
          © ${year} BattleHub • <a href="mailto:contact@battlehub.site" style="color: #6b7280; text-decoration: none;">contact@battlehub.site</a>
        </div>

      </div>
    </body>
    </html>
  `;

  return sendAwsEmail({ to_email, to_name: cleanName, subject, htmlContent });
};

/**
 * 🔒 2. Security Alert: Password Changed (Simple & Professional, No Boxes)
 */
export const sendPasswordChangedEmail = async ({ to_email, user_name, device, unique_id, time }) => {
  const cleanName = user_name || 'Player';
  const cleanUid = unique_id || 'BH-MEMBER';
  const cleanDevice = device || 'Mobile App / Browser';
  const timeFormatted = time ? formatIST(time) : formatIST();
  const year = new Date().getFullYear();

  const subject = `Security Alert: Password changed for your BattleHub account`;
  const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="margin: 0; padding: 28px 20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937; line-height: 1.6; background-color: #ffffff;">
      <div style="max-width: 520px; margin: 0 auto;">
        
        <!-- Brand -->
        <div style="font-size: 22px; font-weight: 800; color: #111827; margin-bottom: 24px; letter-spacing: 0.5px;">
          Battle<span style="color: #f97316;">Hub</span>
        </div>

        <h2 style="font-size: 17px; font-weight: 700; color: #111827; margin: 0 0 14px 0;">
          Hello ${cleanName},
        </h2>

        <p style="font-size: 14px; color: #374151; margin: 0 0 18px 0; line-height: 1.6;">
          The password for your BattleHub account (<strong>${to_email}</strong>) was recently changed.
        </p>

        <!-- Clean Details (Flat, No Boxes) -->
        <div style="margin: 20px 0; line-height: 1.9; font-size: 14px; color: #374151;">
          <div><strong>Date & Time:</strong> ${timeFormatted}</div>
          <div><strong>Device:</strong> ${cleanDevice}</div>
          <div><strong>Account UID:</strong> <span style="font-family: monospace; font-weight: 700; color: #f97316;">${cleanUid}</span></div>
          <div><strong>Status:</strong> <span style="color: #16a34a; font-weight: 600;">Password Changed Successfully</span></div>
        </div>

        <div style="margin: 20px 0; font-size: 14px; color: #374151; line-height: 1.6;">
          <p style="margin: 0 0 10px 0;">
            • <strong>If you made this change:</strong> No further action is required. You can safely disregard this message.
          </p>
          <p style="margin: 0 0 20px 0;">
            • <strong style="color: #dc2626;">If you did not make this change:</strong> Your account may be compromised. Please reset your password immediately to secure your account.
          </p>
        </div>

        <!-- Clean Flat Button -->
        <div style="margin: 24px 0;">
          <a href="https://www.battlehubff.site/login?action=forgot" style="display: inline-block; background-color: #f97316; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 600; padding: 10px 22px; border-radius: 6px;">
            Reset Password & Secure Account
          </a>
        </div>

        <p style="font-size: 13px; color: #6b7280; margin: 24px 0 0 0; line-height: 1.5;">
          For urgent assistance, contact our security desk at <a href="mailto:contact@battlehub.site" style="color: #4b5563; text-decoration: underline;">contact@battlehub.site</a>.
        </p>

        <!-- Clean Minimal Footer -->
        <div style="margin-top: 32px; padding-top: 18px; border-top: 1px solid #e5e7eb; font-size: 12px; color: #9ca3af;">
          © ${year} BattleHub • Automated Security System
        </div>

      </div>
    </body>
    </html>
  `;

  return sendAwsEmail({ to_email, to_name: cleanName, subject, htmlContent });
};

/**
 * 🚨 3. Security Alert: New Sign-in Detected (Simple & Professional, No Boxes)
 */
export const sendNewLoginAlertEmail = async ({ to_email, user_name, device, unique_id, time }) => {
  const cleanName = user_name || 'Player';
  const cleanUid = unique_id || 'BH-MEMBER';
  const cleanDevice = device || 'Mobile Device / Web Browser';
  const timeFormatted = time ? formatIST(time) : formatIST();
  const year = new Date().getFullYear();

  const subject = `Security Alert: New sign-in to your BattleHub account`;
  const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="margin: 0; padding: 28px 20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937; line-height: 1.6; background-color: #ffffff;">
      <div style="max-width: 520px; margin: 0 auto;">
        
        <!-- Brand -->
        <div style="font-size: 22px; font-weight: 800; color: #111827; margin-bottom: 24px; letter-spacing: 0.5px;">
          Battle<span style="color: #f97316;">Hub</span>
        </div>

        <h2 style="font-size: 17px; font-weight: 700; color: #111827; margin: 0 0 14px 0;">
          Hello ${cleanName},
        </h2>

        <p style="font-size: 14px; color: #374151; margin: 0 0 18px 0; line-height: 1.6;">
          We detected a new sign-in to your BattleHub account from a device not previously associated with your profile:
        </p>

        <!-- Clean Details (Flat, No Boxes) -->
        <div style="margin: 20px 0; line-height: 1.9; font-size: 14px; color: #374151;">
          <div><strong>Device:</strong> ${cleanDevice}</div>
          <div><strong>Date & Time:</strong> ${timeFormatted}</div>
          <div><strong>Account UID:</strong> <span style="font-family: monospace; font-weight: 700; color: #f97316;">${cleanUid}</span></div>
          <div><strong>Account:</strong> ${to_email}</div>
        </div>

        <div style="margin: 20px 0; font-size: 14px; color: #374151; line-height: 1.6;">
          <p style="margin: 0 0 10px 0;">
            • <strong>If this was you:</strong> You can safely disregard this notice.
          </p>
          <p style="margin: 0 0 20px 0;">
            • <strong style="color: #dc2626;">If you do not recognize this activity:</strong> Someone else may know your password. Change your password immediately to terminate all active sessions across all devices.
          </p>
        </div>

        <!-- Clean Flat Button -->
        <div style="margin: 24px 0;">
          <a href="https://www.battlehubff.site/login?action=forgot" style="display: inline-block; background-color: #f97316; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 600; padding: 10px 22px; border-radius: 6px;">
            Review Activity & Change Password
          </a>
        </div>

        <p style="font-size: 13px; color: #6b7280; margin: 24px 0 0 0; line-height: 1.5;">
          BattleHub maintains a single active mobile session policy. Logging in on a new phone automatically invalidates the previous device's session.
        </p>

        <!-- Clean Minimal Footer -->
        <div style="margin-top: 32px; padding-top: 18px; border-top: 1px solid #e5e7eb; font-size: 12px; color: #9ca3af;">
          © ${year} BattleHub • Security Team
        </div>

      </div>
    </body>
    </html>
  `;

  return sendAwsEmail({ to_email, to_name: cleanName, subject, htmlContent });
};
