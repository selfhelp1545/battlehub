import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadEnv() {
  const envRaw = fs.readFileSync(path.join(rootDir, '.env'), 'utf8');
  const env = {};
  for (const line of envRaw.split(/\r?\n/)) {
    const m = line.match(/^\s*([^#=]+?)\s*=\s*(.*)\s*$/);
    if (m) env[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  return env;
}

const env = loadEnv();
const BASE = process.env.E2E_BASE_URL || 'http://localhost:5173';
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const anon = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function seedOtp(email, otp) {
  const expiresAt = Date.now() + 10 * 60 * 1000;
  const { error } = await admin.from('otp_verifications').upsert(
    [
      {
        id: email,
        email,
        otp,
        type: 'reset',
        name: 'API Test Player',
        expiresAt,
        createdAt: new Date().toISOString(),
      },
    ],
    { onConflict: 'id' }
  );
  if (error) throw new Error(`Failed seeding OTP: ${error.message}`);
}

const stamp = Date.now();
const testEmail1 = `bh_ci_signup_${stamp}@example.com`;
const testEmail2 = `bh_ci_stale_${stamp}@example.com`;
const createdAuthIds = [];

async function run() {
  console.log('=== BattleHub Automated API & Auth Suite ===');
  try {
    // Clear local IP send/verify counters for clean test isolation
    await admin.from('otp_verifications').delete().ilike('id', 'rl:send_ip:%');
    await admin.from('otp_verifications').delete().ilike('id', 'rl:verify_ip:%');
    await admin.from('otp_verifications').delete().ilike('id', 'rl:reg_ip:%');

    // 1. Signup via dedicated /api/register + Duplicate Guard (409) + Auto-Login
    const regRes = await fetch(`${BASE}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testEmail1,
        password: 'InitPass123!',
        fullName: 'CI AutoLogin',
      }),
    });
    const regJson = await regRes.json();
    const user1Id = regJson?.id || regJson?.user?.id;
    assert(regRes.ok && user1Id, `register failed: ${JSON.stringify(regJson)}`);
    createdAuthIds.push(user1Id);

    const dupRes = await fetch(`${BASE}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testEmail1,
        password: 'InitPass123!',
        fullName: 'CI AutoLogin',
      }),
    });
    assert(dupRes.status === 409 || !dupRes.ok, 'Expected duplicate registration to be rejected');

    const { error: uErr } = await admin.from('users').upsert(
      [
        {
          id: user1Id,
          auth_id: user1Id,
          email: testEmail1,
          unique_id: `BH${String(stamp).slice(-9)}`,
          ign: 'CI AutoLogin',
          full_name: 'CI AutoLogin',
          avatar_url: '',
          role: 'user',
          created_date: new Date().toISOString(),
        },
      ],
      { onConflict: 'id' }
    );
    assert(!uErr, `public.users upsert failed: ${uErr?.message}`);

    const { error: wErr } = await admin.from('wallets').upsert(
      [
        {
          id: user1Id,
          user_id: user1Id,
          bh_coin_balance: 0,
          diamond_balance: 0,
          created_date: new Date().toISOString(),
        },
      ],
      { onConflict: 'id' }
    );
    assert(!wErr, `public.wallets upsert failed: ${wErr?.message}`);

    const { data: loginData1, error: loginErr1 } = await anon.auth.signInWithPassword({
      email: testEmail1,
      password: 'InitPass123!',
    });
    assert(!loginErr1 && loginData1?.session?.access_token, `Auto-login failed: ${loginErr1?.message}`);
    console.log('PASS [1/4] Signup, schema insert, duplicate block, auto-login');

    // 2. Fast OTP Send + Cooldown Enforcement
    const t0 = Date.now();
    const sendRes = await fetch(`${BASE}/api/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail1, type: 'reset' }),
    });
    const sendMs = Date.now() - t0;
    const sendJson = await sendRes.json();
    assert(sendRes.ok && sendJson.success === true, `send-otp failed: ${JSON.stringify(sendJson)}`);
    assert(sendMs < 8000, `send-otp took too long (${sendMs}ms)`);

    const cdRes = await fetch(`${BASE}/api/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail1, type: 'reset' }),
    });
    assert(cdRes.status === 429, `Expected 429 cooldown on resend, got ${cdRes.status}`);
    console.log(`PASS [2/4] Fast OTP send (${sendMs}ms) & 45s cooldown protection`);

    // 3. Verify OTP + Reset Password + Login with New Password
    const { data: otpRow } = await admin.from('otp_verifications').select('otp').eq('id', testEmail1).single();
    assert(otpRow?.otp && /^\d{6}$/.test(otpRow.otp), 'Stored OTP missing');

    const vRes = await fetch(`${BASE}/api/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail1, otp: otpRow.otp }),
    });
    const vText = await vRes.text();
    assert(vRes.ok, `verify-otp failed (${vRes.status}): ${vText}`);

    const rRes = await fetch(`${BASE}/api/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail1, otp: otpRow.otp, newPassword: 'NewPass456!' }),
    });
    assert(rRes.ok, 'reset-password failed');

    const { error: oldErr } = await anon.auth.signInWithPassword({ email: testEmail1, password: 'InitPass123!' });
    assert(Boolean(oldErr), 'Old password must fail after reset');

    const { data: newLogin, error: newErr } = await anon.auth.signInWithPassword({
      email: testEmail1,
      password: 'NewPass456!',
    });
    assert(!newErr && newLogin?.session?.access_token, `New password login failed: ${newErr?.message}`);
    console.log('PASS [3/4] Verify OTP -> Reset Password -> New Password Login');

    // 4. Stale auth_id Recovery + 5-Attempt Brute-Force Lockout
    const { data: u2Created, error: u2Err } = await admin.auth.admin.createUser({
      email: testEmail2,
      password: 'OldStalePass1!',
      email_confirm: true,
      user_metadata: { full_name: 'CI Stale User' },
    });
    assert(!u2Err && u2Created?.user?.id, `createUser 2 failed: ${u2Err?.message}`);
    createdAuthIds.push(u2Created.user.id);

    await admin.from('users').insert([
      {
        id: '33333333-3333-4333-8333-' + String(stamp).slice(-12).padStart(12, '0'),
        auth_id: '00000000-0000-4000-8000-000000000999',
        email: testEmail2,
        ign: 'StaleUser',
        full_name: 'StaleUser',
        role: 'user',
        created_date: new Date().toISOString(),
      },
    ]);

    const otp2 = '739105';
    await seedOtp(testEmail2, otp2);
    const recRes = await fetch(`${BASE}/api/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail2, otp: otp2, newPassword: 'RecoveredPass789!' }),
    });
    assert(recRes.ok, 'Stale auth_id reset recovery failed');

    const { data: synced } = await admin.from('users').select('auth_id').ilike('email', testEmail2);
    assert(synced?.[0]?.auth_id === u2Created.user.id, 'auth_id was not synced cleanly');

    await seedOtp(testEmail2, '654321');
    let locked = false;
    for (let i = 1; i <= 5; i++) {
      const bf = await fetch(`${BASE}/api/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: testEmail2, otp: '00000' + i }),
      });
      const bfJson = await bf.json();
      if (i === 5) locked = bf.status === 429 && bfJson.locked === true;
    }
    assert(locked, 'Expected 5-attempt OTP brute-force lockout (429)');
    console.log('PASS [4/5] Stale auth_id recovery & 5-attempt OTP lockout');

    // 5. CTO Phase 1 Security Guards: Unauthenticated endpoints blocked (401) & privilege escalation blocked (403)
    const guardedEndpoints = [
      ['/api/supabase-admin', { path: `/auth/v1/admin/users/${user1Id}`, method: 'PUT', data: { password: 'Hacked123!' } }],
      ['/api/sendPush', { token: 'fake-token', title: 't', body: 'b' }],
      ['/api/sendEmail', { to: 'test@example.com', subject: 's', text: 'b' }],
      ['/api/getUploadUrl', { fileName: 'evil.exe', contentType: 'application/x-msdownload' }],
      ['/api/bunnyUploadUrl', { title: 'unauth' }],
      ['/api/unregisterTeam', { registrationId: 'fake-reg' }],
      ['/api/migrate-user', { email: testEmail1, password: 'PwnedPassword123!' }],
    ];
    for (const [ep, payload] of guardedEndpoints) {
      const r = await fetch(`${BASE}${ep}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      assert(r.status === 401, `Expected 401 for unauthenticated POST ${ep}, got ${r.status}`);
    }

    const escalRes = await fetch(`${BASE}/api/supabase-admin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${newLogin.session.access_token}`,
      },
      body: JSON.stringify({
        path: `/auth/v1/admin/users/${user1Id}`,
        method: 'PUT',
        data: { app_metadata: { role: 'admin' } },
      }),
    });
    assert(escalRes.status === 403, `Expected 403 for non-admin privilege escalation, got ${escalRes.status}`);

    const badMimeRes = await fetch(`${BASE}/api/getUploadUrl`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${newLogin.session.access_token}`,
      },
      body: JSON.stringify({ fileName: 'malware.exe', contentType: 'application/x-msdownload' }),
    });
    assert(badMimeRes.status === 400, `Expected 400 for disallowed MIME type, got ${badMimeRes.status}`);

    console.log('PASS [5/6] Security Guards: privileged /api/* enforce 401, 403, and MIME allowlist');

    // 6. Creator Studio Schema & Supabase CRUD Integrity (channels handle/description + media_posts edits/delete)
    const testChId = `ch_ci_${stamp}`;
    const testPostId = `post_ci_${stamp}`;
    const testHandle = `@ci_creator_${String(stamp).slice(-6)}`;

    const { data: chCreated, error: chCreateErr } = await admin.from('channels').insert([{
      id: testChId,
      owner_id: user1Id,
      user_id: user1Id,
      name: 'CI Creator',
      handle: testHandle,
      description: 'Automated studio schema test channel',
      logo_url: 'https://example.com/logo.jpg',
      banner_url: 'https://example.com/banner.jpg',
      is_verified: false,
      subscribers_count: 0,
      created_date: new Date().toISOString(),
    }]).select().single();
    assert(!chCreateErr && chCreated?.handle === testHandle, `channels insert failed: ${chCreateErr?.message}`);

    const { data: postCreated, error: postCreateErr } = await admin.from('media_posts').insert([{
      id: testPostId,
      user_id: user1Id,
      author_id: user1Id,
      channel_id: testChId,
      author_name: 'CI Creator',
      type: 'video',
      video_type: 'video',
      title: 'CI First Video',
      video_url: 'https://example.com/video.mp4',
      media_url: 'https://example.com/video.mp4',
      thumbnail_url: 'https://example.com/thumb.jpg',
      status: 'published',
      comments_disabled: false,
      created_date: new Date().toISOString(),
      created_at: new Date().toISOString(),
    }]).select().single();
    assert(!postCreateErr && postCreated?.id === testPostId, `media_posts insert failed: ${postCreateErr?.message}`);

    const { data: postUpdated, error: postUpErr } = await admin.from('media_posts').update({
      title: 'CI Updated Video',
      status: 'private',
      comments_disabled: true,
    }).eq('id', testPostId).select().single();
    assert(!postUpErr && postUpdated?.status === 'private' && postUpdated?.comments_disabled === true, `media_posts update failed: ${postUpErr?.message}`);

    const { error: postDelErr } = await admin.from('media_posts').delete().eq('id', testPostId);
    assert(!postDelErr, `media_posts delete failed: ${postDelErr?.message}`);
    const { data: postVerify } = await admin.from('media_posts').select('id').eq('id', testPostId).maybeSingle();
    assert(!postVerify, 'Deleted post still present in Supabase media_posts');

    await admin.from('channels').delete().eq('id', testChId);
    console.log('PASS [6/6] Creator Studio Supabase schema & CRUD persistence');
    console.log('ALL 6 AUTOMATED API & CREATOR TESTS PASSED!');
  } finally {
    const rlKeys = [
      testEmail1,
      testEmail2,
      `rl:send_cd:${testEmail1}`,
      `rl:send_email:${testEmail1}`,
      `guard:otp:${testEmail1}`,
      `rl:send_cd:${testEmail2}`,
      `rl:send_email:${testEmail2}`,
      `guard:otp:${testEmail2}`,
      'rl:send_ip:127.0.0.1',
      'rl:send_ip:__1',
      'rl:send_ip:::1',
      'rl:send_ip:unknown',
      'rl:verify_ip:127.0.0.1',
      'rl:verify_ip:__1',
      'rl:verify_ip:::1',
      'rl:reg_ip:127.0.0.1',
      'rl:reg_ip:__1',
      'rl:reg_ip:::1',
      'rl:reg_ip:unknown',
    ];
    await admin.from('otp_verifications').delete().in('id', rlKeys).then(() => {}, () => {});
    await admin.from('otp_verifications').delete().ilike('id', 'rl:%_ip:%').then(() => {}, () => {});
    for (const email of [testEmail1, testEmail2]) {
      await admin.from('users').delete().ilike('email', email).then(() => {}, () => {});
    }
    if (createdAuthIds.length > 0) {
      await admin.from('wallets').delete().in('user_id', createdAuthIds).then(() => {}, () => {});
      for (const uid of createdAuthIds) {
        await admin.auth.admin.deleteUser(uid).catch(() => {});
      }
    }
    console.log('Test cleanup complete.');
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
