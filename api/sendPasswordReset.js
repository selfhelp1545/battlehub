import { applyCors } from './_authGuard.js';

export default async function handler(req, res) {
  applyCors(req, res, { methods: 'OPTIONS,POST' });

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  return res.status(410).json({
    success: false,
    error: 'Password reset link system has been removed. Please use the 6-digit OTP reset flow in-app.'
  });
}
