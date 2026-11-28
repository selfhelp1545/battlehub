import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { supabaseAdmin } from './supabaseAdmin.js';
import { applyCors, getBearerToken } from './_authGuard.js';

function getFirebaseAuth() {
  if (!getApps().length) {
    let sa = null;
    if (process.env.FIREBASE_SERVICE_ACCOUNT) {
      try { sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT); } catch (_) {}
    }
    if (!sa) {
      const p = resolve(process.cwd(), 'serviceAccountKey.json');
      if (existsSync(p)) {
        try { sa = JSON.parse(readFileSync(p, 'utf8')); } catch (_) {}
      }
    }
    if (sa) initializeApp({ credential: cert(sa) });
    else initializeApp();
  }
  return getAuth();
}

export default async function handler(req, res) {
  applyCors(req, res, { methods: 'OPTIONS,POST' });

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });

  try {
    const { email, password, fullName, firebaseIdToken } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    let authorized = false;
    if (firebaseIdToken) {
      try {
        const decoded = await getFirebaseAuth().verifyIdToken(String(firebaseIdToken));
        if (decoded?.email && decoded.email.toLowerCase() === cleanEmail) authorized = true;
      } catch (_) {
        return res.status(401).json({ success: false, message: 'Invalid Firebase identity proof.' });
      }
    } else {
      const bearer = getBearerToken(req);
      if (bearer) {
        const { data: uData } = await supabaseAdmin.auth.getUser(bearer).catch(() => ({ data: null }));
        if (uData?.user?.email?.toLowerCase() === cleanEmail) authorized = true;
      }
    }
    if (!authorized) {
      return res.status(401).json({ success: false, message: 'Authentication proof required to migrate account.' });
    }
    const cleanName = (fullName || cleanEmail.split('@')[0] || '').trim();

    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    // 1. Check if user already exists in public.users (handles duplicate email rows safely)
    const { data: existingPublicUsers } = await supabaseAdmin
      .from('users')
      .select('id, email, auth_id')
      .ilike('email', cleanEmail)
      .limit(10);
    const existingPublicUser = Array.isArray(existingPublicUsers)
      ? (existingPublicUsers.find(u => u?.auth_id && UUID_REGEX.test(u.auth_id)) || existingPublicUsers[0])
      : null;

    let authUserId = (existingPublicUser?.auth_id && UUID_REGEX.test(existingPublicUser.auth_id))
      ? existingPublicUser.auth_id
      : null;

    if (authUserId) {
      // User exists in Supabase Auth -> update password (with stale UUID fallback)
      const { error: upErr } = await supabaseAdmin.auth.admin.updateUserById(authUserId, {
        password: password,
        email_confirm: true
      });
      if (upErr) {
        try {
          const { data: linkData } = await supabaseAdmin.auth.admin.generateLink({ type: 'recovery', email: cleanEmail });
          if (linkData?.user?.id) {
            authUserId = linkData.user.id;
            await supabaseAdmin.auth.admin.updateUserById(authUserId, { password: password, email_confirm: true });
          } else {
            authUserId = null;
          }
        } catch (e) {
          authUserId = null;
        }
      }
    }

    if (!authUserId) {
      // 2. Create user in Supabase Auth
      const { data: newUser, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email: cleanEmail,
        password: password,
        email_confirm: true,
        user_metadata: {
          full_name: cleanName,
          ign: cleanName,
          migrated_from: 'firebase'
        }
      });

      if (createErr) {
        if (createErr.message?.includes('already been registered') || createErr.status === 422) {
          try {
            const { data: linkData } = await supabaseAdmin.auth.admin.generateLink({ type: 'recovery', email: cleanEmail });
            if (linkData?.user?.id) {
              authUserId = linkData.user.id;
              await supabaseAdmin.auth.admin.updateUserById(authUserId, { password: password, email_confirm: true });
            }
          } catch (e) {}
          if (!authUserId) {
            return res.status(200).json({ success: true, message: 'User already in Supabase Auth.' });
          }
        } else {
          return res.status(400).json({ success: false, message: createErr.message });
        }
      } else {
        authUserId = newUser?.user?.id;
      }
    }

    // 3. Link auth_id in public.users across matching rows if records exist
    if (authUserId) {
      if (existingPublicUser) {
        await supabaseAdmin
          .from('users')
          .update({ auth_id: authUserId })
          .ilike('email', cleanEmail);
      } else {
        // Create public.users profile row if missing
        await supabaseAdmin.from('users').insert([{
          id: authUserId,
          auth_id: authUserId,
          email: cleanEmail,
          full_name: cleanName,
          ign: cleanName,
          avatar_url: '',
          role: cleanEmail === 'shopecdiv@gmail.com' ? 'admin' : 'user',
          created_date: new Date().toISOString()
        }]);

        // Create initial wallet
        await supabaseAdmin.from('wallets').insert([{
          id: authUserId,
          user_id: authUserId,
          bh_coin_balance: 0,
          diamond_balance: 0,
          created_date: new Date().toISOString()
        }]);
      }
    }

    return res.status(200).json({ success: true, message: 'User migrated to Supabase Auth successfully.' });
  } catch (err) {
    console.error('Error migrating user:', err);
    return res.status(500).json({ success: false, message: err.message || 'Internal server error.' });
  }
}
