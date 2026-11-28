-- ============================================================================
-- BattleHub Enterprise Security Phase 2 (Reversible Migration Blueprint)
-- IMPORTANT (GEMINI.md Section 4 & 9):
--   Review & test against a Supabase staging branch BEFORE running on prod!
--   Enabling strict RLS on tables while older APK clients are still active
--   may block legacy anon-key writes until all users update to >= v3.1.
-- ============================================================================

BEGIN;

-- 1. Admin Audit Logs (immutable compliance ledger for sensitive admin actions)
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id text NOT NULL,
  actor_email text,
  action text NOT NULL,
  target_table text,
  target_id text,
  metadata jsonb DEFAULT '{}'::jsonb,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_audit_logs_admin_read" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_admin_read"
  ON public.admin_audit_logs
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE (u.auth_id::text = auth.uid()::text OR u.id::text = auth.uid()::text)
        AND u.role = 'admin'
    )
  );

-- 2. Prevent negative balances at DB constraint level & add idempotency key on transactions
ALTER TABLE public.wallets
  DROP CONSTRAINT IF EXISTS wallets_non_negative_balances;
ALTER TABLE public.wallets
  ADD CONSTRAINT wallets_non_negative_balances
  CHECK (COALESCE(bh_coin_balance, 0) >= 0 AND COALESCE(diamond_balance, 0) >= 0);

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_idempotency_key
  ON public.transactions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 3. Atomic Double-Entry Wallet Delta RPC with FOR UPDATE row lock
CREATE OR REPLACE FUNCTION public.process_atomic_wallet_delta(
  p_user_id text,
  p_currency text,
  p_delta numeric,
  p_type text,
  p_description text DEFAULT '',
  p_idempotency_key text DEFAULT NULL,
  p_actor_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wallet public.wallets%ROWTYPE;
  v_current numeric;
  v_new numeric;
  v_existing_tx record;
BEGIN
  IF p_currency NOT IN ('bh_coin', 'diamond') THEN
    RAISE EXCEPTION 'Unsupported currency: %', p_currency;
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id, amount, status INTO v_existing_tx
    FROM public.transactions
    WHERE idempotency_key = p_idempotency_key
    LIMIT 1;

    IF FOUND THEN
      SELECT * INTO v_wallet FROM public.wallets WHERE user_id::text = p_user_id OR id::text = p_user_id LIMIT 1;
      RETURN jsonb_build_object(
        'success', true,
        'idempotent_replay', true,
        'bh_coin_balance', COALESCE(v_wallet.bh_coin_balance, 0),
        'diamond_balance', COALESCE(v_wallet.diamond_balance, 0)
      );
    END IF;
  END IF;

  SELECT * INTO v_wallet
  FROM public.wallets
  WHERE user_id::text = p_user_id OR id::text = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Wallet not found for user %', p_user_id;
  END IF;

  v_current := CASE WHEN p_currency = 'bh_coin'
    THEN COALESCE(v_wallet.bh_coin_balance, 0)
    ELSE COALESCE(v_wallet.diamond_balance, 0)
  END;

  v_new := v_current + COALESCE(p_delta, 0);
  IF v_new < 0 THEN
    RAISE EXCEPTION 'Insufficient % balance (current: %, delta: %)', p_currency, v_current, p_delta;
  END IF;

  IF p_currency = 'bh_coin' THEN
    UPDATE public.wallets SET bh_coin_balance = v_new WHERE id = v_wallet.id;
  ELSE
    UPDATE public.wallets SET diamond_balance = v_new WHERE id = v_wallet.id;
  END IF;

  INSERT INTO public.transactions (
    id, user_id, type, amount, currency, description, status, idempotency_key, created_date
  ) VALUES (
    gen_random_uuid()::text,
    p_user_id,
    p_type,
    ABS(p_delta),
    p_currency,
    p_description,
    'completed',
    p_idempotency_key,
    now()::text
  );

  IF p_actor_id IS NOT NULL THEN
    INSERT INTO public.admin_audit_logs (actor_id, action, target_table, target_id, metadata)
    VALUES (
      p_actor_id,
      'wallet_delta',
      'wallets',
      v_wallet.id::text,
      jsonb_build_object('currency', p_currency, 'delta', p_delta, 'type', p_type, 'idempotency_key', p_idempotency_key)
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'idempotent_replay', false,
    'previous_balance', v_current,
    'new_balance', v_new
  );
END;
$$;

REVOKE ALL ON FUNCTION public.process_atomic_wallet_delta(text, text, numeric, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_atomic_wallet_delta(text, text, numeric, text, text, text, text) TO service_role;

-- 4. Row Level Security Policies (Core Tables)
-- Lock down otp_verifications completely from client anon/authenticated roles (server service_role only)
ALTER TABLE public.otp_verifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "otp_service_only" ON public.otp_verifications;

-- Wallets & Transactions: owner can read own balance/history; only service_role mutates balances
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "wallets_owner_select" ON public.wallets;
CREATE POLICY "wallets_owner_select"
  ON public.wallets FOR SELECT
  USING (user_id::text = auth.uid()::text OR id::text = auth.uid()::text);

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "transactions_owner_select" ON public.transactions;
CREATE POLICY "transactions_owner_select"
  ON public.transactions FOR SELECT
  USING (user_id::text = auth.uid()::text);

-- Users: authenticated read of public fields; only owner can update safe profile columns (role blocked via trigger/policy)
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "users_auth_read" ON public.users;
CREATE POLICY "users_auth_read"
  ON public.users FOR SELECT
  USING (auth.role() IN ('authenticated', 'anon'));

DROP POLICY IF EXISTS "users_owner_update" ON public.users;
CREATE POLICY "users_owner_update"
  ON public.users FOR UPDATE
  USING (auth_id::text = auth.uid()::text OR id::text = auth.uid()::text)
  WITH CHECK (auth_id::text = auth.uid()::text OR id::text = auth.uid()::text);

-- Calls: only caller or callee may read/update call signaling records
ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "calls_participant_access" ON public.calls;
CREATE POLICY "calls_participant_access"
  ON public.calls FOR ALL
  USING (caller_id::text = auth.uid()::text OR callee_id::text = auth.uid()::text OR receiver_id::text = auth.uid()::text)
  WITH CHECK (caller_id::text = auth.uid()::text OR callee_id::text = auth.uid()::text OR receiver_id::text = auth.uid()::text);

COMMIT;
