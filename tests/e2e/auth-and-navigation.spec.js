import fs from 'fs';
import path from 'path';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

function loadEnv() {
  const envRaw = fs.readFileSync(path.resolve(process.cwd(), '.env'), 'utf8');
  const env = {};
  for (const line of envRaw.split(/\r?\n/)) {
    const m = line.match(/^\s*([^#=]+?)\s*=\s*(.*)\s*$/);
    if (m) env[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  return env;
}

const env = loadEnv();
const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

test.describe('BattleHub Auth, Keep-Alive Navigation & Social Drawers E2E', () => {
  const stamp = Date.now();
  const email = `bh_pw_e2e_${stamp}@example.com`;
  const password = 'Playwright123!';
  let createdUid = null;

  test.beforeAll(async () => {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: 'PW Tester', ign: 'PW_Tester' },
    });
    if (error || !data?.user?.id) throw new Error(`Setup user failed: ${error?.message}`);
    createdUid = data.user.id;

    await admin.from('users').upsert(
      [
        {
          id: createdUid,
          auth_id: createdUid,
          email,
          unique_id: `BH${String(stamp).slice(-9)}`,
          ign: 'PW_Tester',
          full_name: 'PW Tester',
          avatar_url: '',
          role: 'user',
          created_date: new Date().toISOString(),
        },
      ],
      { onConflict: 'id' }
    );
    await admin.from('wallets').upsert(
      [
        {
          id: createdUid,
          user_id: createdUid,
          bh_coin_balance: 0,
          diamond_balance: 0,
          created_date: new Date().toISOString(),
        },
      ],
      { onConflict: 'id' }
    );
  });

  test.afterAll(async () => {
    if (createdUid) {
      await admin.from('wallets').delete().eq('user_id', createdUid).then(() => {}, () => {});
      await admin.from('users').delete().ilike('email', email).then(() => {}, () => {});
      await admin.auth.admin.deleteUser(createdUid).catch(() => {});
    }
  });

  test('renders login & forgot-password OTP UI cleanly with zero uncaught errors', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/auth/login');
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.locator('input[type="password"]')).toBeVisible();

    await page.getByText('Forgot Password?', { exact: false }).click();
    await expect(page.getByText('Forgot Password', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: /Get 6-Digit Code/i })).toBeVisible();

    // Ensure removed password reset link system stays gone
    await expect(page.getByText('Or send password reset link', { exact: false })).toHaveCount(0);

    await page.getByText('Back to login', { exact: false }).click();
    expect(pageErrors).toEqual([]);
  });

  test('signs in, navigates Keep-Alive tabs smoothly, and opens Friends/Chats without runtime crashes', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/auth/login');
    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[type="password"]').fill(password);
    await page.locator('form button[type="submit"]').click();

    // Wait for authenticated Home & Keep-Alive container
    await expect(page.locator('#keep-alive-tab-home')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#main-header')).toBeVisible();

    // Switch through Bottom Navigation tabs cleanly
    await page.getByRole('link', { name: 'Play', exact: true }).click();
    await expect(page.locator('#keep-alive-tab-tournaments')).toBeVisible({ timeout: 10000 });

    await page.getByRole('link', { name: 'Hub', exact: true }).click();
    await expect(page.locator('#keep-alive-tab-profile')).toBeVisible({ timeout: 10000 });

    // Verify Hub Create / Creator Studio button works cleanly without runtime errors
    const creatorBtn = page.getByTestId('hub-creator-btn');
    await expect(creatorBtn).toBeVisible({ timeout: 10000 });
    const btnText = (await creatorBtn.innerText()).trim();
    expect(['Create', 'Creator Studio']).toContain(btnText);
    await creatorBtn.click();
    if (btnText === 'Creator Studio') {
      await expect(page.getByText('Upload', { exact: false }).first()).toBeVisible({ timeout: 10000 });
      await page.locator('button[title="Back to Hub"]').click();
    } else {
      await expect(page.getByText('CREATOR ACCESS', { exact: false })).toBeVisible({ timeout: 10000 });
      await page.keyboard.press('Escape');
    }

    // Switch to Watch (/MediaFeed), ensure full-height Reels & active <video> render cleanly, check Videos tab, then exit via Back to Home
    await page.getByRole('link', { name: 'Watch', exact: true }).click();
    await expect(page).toHaveURL(/\/MediaFeed/i, { timeout: 10000 });
    const reelsBtn = page.getByRole('button', { name: 'Reels' });
    await expect(reelsBtn).toBeVisible({ timeout: 10000 });
    const reelsBox = await reelsBtn.boundingBox();
    expect(reelsBox && reelsBox.y > 400).toBeTruthy();
    const firstReelVideo = page.locator('video').first();
    await expect(firstReelVideo).toBeVisible({ timeout: 15000 });
    const videoBox = await firstReelVideo.boundingBox();
    expect(videoBox && videoBox.width >= 300 && videoBox.height >= 400).toBeTruthy();
    await page.getByRole('button', { name: 'Videos' }).click();
    await expect(page.getByRole('heading', { name: 'Explore', exact: true })).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: 'Back to Home' }).click();
    await expect(page.locator('#keep-alive-tab-profile')).toBeVisible({ timeout: 10000 });

    // Open Chats Drawer from Hub to verify no ReferenceError crash occurs
    const chatsTrigger = page.getByRole('button', { name: /Chats/i }).first();
    await expect(chatsTrigger).toBeVisible({ timeout: 10000 });
    await chatsTrigger.click();
    await expect(page.getByText('CHATS', { exact: false }).first()).toBeVisible({ timeout: 10000 });

    // Verify OrganiserDashboard hides the main top header cleanly
    await page.goto('/OrganiserDashboard');
    await expect(page.locator('#main-header')).toHaveCount(0);

    expect(pageErrors).toEqual([]);
  });
});
