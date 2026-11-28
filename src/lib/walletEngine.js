import { User } from "@/entities/User";
import { cacheInvalidateAll } from "@/lib/cache";
import { supabase } from "@/lib/supabaseClient";
import { getAllUserIds } from "@/lib/utils";

// ═══════════════════════════════════════════════════════════
// 🔒 BattleHub Wallet Engine v3.0 — Supabase PostgreSQL RPC
// High-Speed, Atomic, Row-Level-Security Protected
// ═══════════════════════════════════════════════════════════

// 🚀 Cross-Tab Broadcast Channel
const walletBroadcastChannel = typeof window !== "undefined" && "BroadcastChannel" in window 
  ? new BroadcastChannel("battlehub_wallet_sync") 
  : null;

const notifyRealtimeSync = (newBalances) => {
  if (typeof window !== "undefined") {
    cacheInvalidateAll();
    window.dispatchEvent(new CustomEvent("wallet_balance_updated", { detail: { newBalances } }));
    window.dispatchEvent(new CustomEvent("wallet-balance-updated", { detail: { newBalances } }));
    
    if (walletBroadcastChannel) {
      walletBroadcastChannel.postMessage({ type: "SYNC_BALANCE", newBalances, timestamp: Date.now() });
    }

    try {
      localStorage.setItem("battlehub_wallet_sync_trigger", Date.now().toString());
    } catch (e) {}
  }
};

/**
 * Helper to get current authenticated user's ID
 */
async function getCurrentUserId() {
  try {
    const user = await User.me();
    if (user?.id) return user.id;
    if (user?.auth_id) return user.auth_id;
  } catch (e) {}

  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user?.id) return session.user.id;
  } catch (e) {}

  return null;
}

/**
 * 🏦 BattleHub 3-Bucket Wallet Engine
 */
export const WalletEngine = {
  /**
   * Fetch current user's 3-bucket wallet balances and transaction history directly from Supabase
   */
  async getWalletData() {
    try {
      cacheInvalidateAll();

      const user = await User.me();
      if (!user) return { success: false, error: "User not authenticated" };

      const uId = user.id;
      const authId = user.auth_id || user.id;

      // 1. Fetch wallet record from public.wallets
      let account = null;
      try {
        const allIds = getAllUserIds(user);
        const orFilter = allIds.map(id => `user_id.eq.${id},id.eq.${id}`).join(',');
        const { data: wallets, error: wErr } = await supabase
          .from('wallets')
          .select('*')
          .or(orFilter);

        if (!wErr && wallets && wallets.length > 0) {
          if (wallets.length === 1) {
            account = wallets[0];
          } else {
            // Intelligently select wallet with largest funds/activity
            account = wallets.reduce((prev, curr) => {
              const prevCoins = (prev.bh_coin_balance || 0) + (prev.bonus || 0) + (prev.winnings || 0);
              const currCoins = (curr.bh_coin_balance || 0) + (curr.bonus || 0) + (curr.winnings || 0);
              return currCoins > prevCoins ? curr : prev;
            }, wallets[0]);
          }
        }
      } catch (err) {
        console.warn("[WalletEngine] Error loading wallets from Supabase:", err);
      }

      if (!account) {
        account = { 
          id: uId,
          user_id: uId,
          deposit: 0, 
          bonus: 0, 
          winnings: 0, 
          bh_coin_balance: 0, 
          diamond_balance: 0, 
          transactions: [] 
        };
      }

      // 2. Fetch redeem requests
      let redeemReqs = [];
      try {
        const { data: rData, error: rErr } = await supabase
          .from('redeem_requests')
          .select('*')
          .or(`user_id.eq.${uId},user_id.eq.${authId}`)
          .order('created_date', { ascending: false })
          .limit(50);

        if (!rErr && rData) {
          redeemReqs = rData;
        }
      } catch (err) {
        console.warn("[WalletEngine] Error loading redeem_requests:", err);
      }

      // 3. Fetch payment requests
      let paymentReqs = [];
      try {
        const { data: pData, error: pErr } = await supabase
          .from('payment_requests')
          .select('*')
          .or(`user_id.eq.${uId},user_id.eq.${authId}`)
          .order('created_date', { ascending: false })
          .limit(50);

        if (!pErr && pData) {
          paymentReqs = pData;
        }
      } catch (err) {
        console.warn("[WalletEngine] Error loading payment_requests:", err);
      }

      let deposit = Number(account?.deposit || account?.deposit_balance || 0);
      let bonus = Number(account?.bonus || account?.bonus_balance || 0);
      let winnings = Number(account?.winnings || account?.winnings_balance || 0);
      let rawTotal = Number(account?.bh_coin_balance || 0);

      if (rawTotal > (deposit + bonus + winnings)) {
        bonus = rawTotal - deposit - winnings;
      } else if (rawTotal < (deposit + bonus + winnings) && rawTotal >= 0) {
        const sum = deposit + bonus + winnings;
        if (sum > 0) {
          const ratio = rawTotal / sum;
          deposit = Math.floor(deposit * ratio);
          bonus = Math.floor(bonus * ratio);
          winnings = rawTotal - deposit - bonus;
        }
      }
      const totalCoins = Math.max(0, rawTotal);

      // Ensure transactions array is cleanly sorted with newest first
      const txs = Array.isArray(account?.transactions) ? [...account.transactions] : [];
      txs.sort((a, b) => new Date(b.timestamp || b.created_at || 0) - new Date(a.timestamp || a.created_at || 0));

      return {
        success: true,
        user,
        account,
        deposit,
        bonus,
        winnings,
        totalCoins,
        diamonds: account?.diamond_balance || 0,
        transactions: txs,
        redeemRequests: redeemReqs || [],
        paymentRequests: paymentReqs || []
      };
    } catch (err) {
      console.error("WalletEngine.getWalletData error:", err);
      return { success: false, error: err.message };
    }
  },

  /**
   * Subscribe to Real-Time Balance Updates
   */
  subscribeToUpdates(onUpdateCallback) {
    if (typeof window === "undefined") return () => {};

    const handleLocalEvent = () => {
      cacheInvalidateAll();
      onUpdateCallback();
    };
    window.addEventListener("wallet_balance_updated", handleLocalEvent);
    window.addEventListener("wallet-balance-updated", handleLocalEvent);

    const handleBroadcastMessage = (event) => {
      if (event.data?.type === "SYNC_BALANCE") {
        cacheInvalidateAll();
        onUpdateCallback();
      }
    };
    if (walletBroadcastChannel) {
      walletBroadcastChannel.addEventListener("message", handleBroadcastMessage);
    }

    const handleStorageEvent = (e) => {
      if (e.key === "battlehub_wallet_sync_trigger") {
        cacheInvalidateAll();
        onUpdateCallback();
      }
    };
    window.addEventListener("storage", handleStorageEvent);

    return () => {
      window.removeEventListener("wallet_balance_updated", handleLocalEvent);
      window.removeEventListener("wallet-balance-updated", handleLocalEvent);
      if (walletBroadcastChannel) {
        walletBroadcastChannel.removeEventListener("message", handleBroadcastMessage);
      }
      window.removeEventListener("storage", handleStorageEvent);
    };
  },

  /**
   * 🔒 Credit Coins — Atomic Supabase PostgreSQL RPC
   */
  async creditCoins(amount, bucketType = "BONUS", source = "REWARD_AD", description = "Earned Reward Bonus") {
    try {
      const userId = await getCurrentUserId();
      if (!userId) throw new Error("Not logged in");

      const numAmount = Number(amount);
      if (isNaN(numAmount) || numAmount <= 0) throw new Error("Invalid coin amount");

      const { data, error } = await supabase.rpc('credit_wallet_coins', {
        p_user_id: userId,
        p_amount: numAmount,
        p_bucket: String(bucketType).toLowerCase(),
        p_description: `${source}: ${description}`
      });

      if (error) throw new Error(error.message);
      if (!data?.success) throw new Error(data?.error || "Failed to credit coins");

      const newBalance = Number(data.new_balance || 0);
      notifyRealtimeSync({ totalCoins: newBalance });
      return { success: true, totalCoins: newBalance };
    } catch (err) {
      console.error("WalletEngine.creditCoins error:", err);
      return { success: false, error: err.message };
    }
  },

  /**
   * 🔒 Claim Promo / Gift Code — Atomic Supabase PostgreSQL RPC
   */
  async claimPromoCode(code) {
    try {
      const userId = await getCurrentUserId();
      if (!userId) return { success: false, error: "Not logged in" };

      const cleanCode = (code || "").trim().toUpperCase();
      if (!cleanCode) return { success: false, error: "Please enter a valid Gift/Promo Code" };

      const { data, error } = await supabase.rpc('claim_redeem_code', {
        p_user_id: userId,
        p_code: cleanCode
      });

      if (error) return { success: false, error: error.message };
      if (!data?.success) return { success: false, error: data?.error || "Invalid code" };

      const newBalance = Number(data.new_balance || 0);
      notifyRealtimeSync({ totalCoins: newBalance });
      return { success: true, message: data.message, totalCoins: newBalance };
    } catch (err) {
      console.error("WalletEngine.claimPromoCode error:", err);
      return { success: false, error: err.message };
    }
  },

  /**
   * 🔒 Claim Welcome Bonus — Atomic Supabase PostgreSQL RPC
   */
  async claimWelcomeBonus(amount = 20) {
    try {
      const userId = await getCurrentUserId();
      if (!userId) return { success: false, error: "Not logged in" };

      const { data, error } = await supabase.rpc('claim_welcome_bonus', {
        p_user_id: userId,
        p_amount: Number(amount)
      });

      if (error) return { success: false, error: error.message };
      if (!data?.success) return { success: false, error: data?.error || "Welcome bonus unavailable" };

      const newBalance = Number(data.new_balance || 0);
      notifyRealtimeSync({ totalCoins: newBalance });
      return { success: true, newBalance, message: data.message };
    } catch (err) {
      console.error("WalletEngine.claimWelcomeBonus error:", err);
      return { success: false, error: err.message };
    }
  },

  /**
   * 🔒 Claim Referral Bonus — Atomic Supabase PostgreSQL RPC
   */
  async claimReferral(amount, friendCount) {
    try {
      const userId = await getCurrentUserId();
      if (!userId) return { success: false, error: "Not logged in" };

      const { data, error } = await supabase.rpc('claim_referral_bonus', {
        p_user_id: userId,
        p_amount: Number(amount),
        p_friend_count: Number(friendCount || 1)
      });

      if (error) return { success: false, error: error.message };
      if (!data?.success) return { success: false, error: data?.error || "Failed to claim referral bonus" };

      const newBalance = Number(data.new_balance || 0);
      notifyRealtimeSync({ totalCoins: newBalance });
      return { success: true, newBalance };
    } catch (err) {
      console.error("WalletEngine.claimReferral error:", err);
      return { success: false, error: err.message };
    }
  },

  /**
   * 🔒 Request Reward Catalog Redeem — Atomic Supabase PostgreSQL RPC
   */
  async requestRedeem(rewardType, itemTitle, coinCost, targetAccountDetails) {
    try {
      const userId = await getCurrentUserId();
      if (!userId) return { success: false, error: "Not logged in" };

      const cost = Number(coinCost);
      if (isNaN(cost) || cost <= 0) return { success: false, error: "Invalid coin cost" };

      const { data, error } = await supabase.rpc('request_wallet_redeem', {
        p_user_id: userId,
        p_reward_type: String(rewardType || 'REWARD_REDEEM'),
        p_item_title: String(itemTitle || 'Reward Item'),
        p_coin_cost: cost,
        p_target_details: String(targetAccountDetails || '')
      });

      if (error) return { success: false, error: error.message };
      if (!data?.success) return { success: false, error: data?.error || "Failed to redeem reward" };

      const newBalance = Number(data.new_balance || 0);
      notifyRealtimeSync({ totalCoins: newBalance });
      return { success: true, newBalance, requestId: data.request_id, message: data.message };
    } catch (err) {
      console.error("WalletEngine.requestRedeem error:", err);
      return { success: false, error: err.message };
    }
  },

  /**
   * 🔒 Request Bank / UPI Withdrawal — Atomic Supabase PostgreSQL RPC
   */
  async requestWithdrawal(amount, payoutDetails) {
    try {
      const userId = await getCurrentUserId();
      if (!userId) return { success: false, error: "Not logged in" };

      const numAmount = Number(amount);
      if (isNaN(numAmount) || numAmount <= 0) return { success: false, error: "Invalid withdrawal amount" };

      const targetStr = typeof payoutDetails === 'object' ? JSON.stringify(payoutDetails) : String(payoutDetails || '');

      const { data, error } = await supabase.rpc('request_wallet_redeem', {
        p_user_id: userId,
        p_reward_type: payoutDetails?.method || 'UPI/Bank Withdrawal',
        p_item_title: `₹${numAmount} Cash Withdrawal`,
        p_coin_cost: numAmount,
        p_target_details: targetStr
      });

      if (error) return { success: false, error: error.message };
      if (!data?.success) return { success: false, error: data?.error || "Failed to process withdrawal" };

      const newBalance = Number(data.new_balance || 0);
      notifyRealtimeSync({ totalCoins: newBalance });
      return { success: true, newBalance, requestId: data.request_id, message: data.message };
    } catch (err) {
      console.error("WalletEngine.requestWithdrawal error:", err);
      return { success: false, error: err.message };
    }
  },

  /**
   * 🔒 Tournament Join — Atomic Supabase PostgreSQL RPC
   */
  async deductTournamentFee(tournamentId, tournamentTitle, entryFee, paymentMethod = 'BH Coin') {
    try {
      if (!entryFee || Number(entryFee) <= 0) {
        return { success: true, message: 'Free tournament', newBalance: null };
      }

      const userId = await getCurrentUserId();
      if (!userId) return { success: false, error: "Not logged in" };

      const fee = Number(entryFee);
      const { data, error } = await supabase.rpc('deduct_tournament_fee', {
        p_user_id: userId,
        p_tournament_id: String(tournamentId),
        p_tournament_title: String(tournamentTitle),
        p_entry_fee: fee,
        p_payment_method: String(paymentMethod)
      });

      if (error) return { success: false, error: error.message };
      if (!data?.success) return { success: false, error: data?.error || "Insufficient coin balance" };

      const newBalance = Number(data.new_balance || 0);
      notifyRealtimeSync({ totalCoins: newBalance });
      return { success: true, newBalance };
    } catch (err) {
      console.error("WalletEngine.deductTournamentFee error:", err);
      return { success: false, error: err.message };
    }
  },

  /**
   * 🔒 Admin Credit User — Atomic Supabase PostgreSQL RPC
   */
  async adminCreditUser(targetUserId, amount, bucket = "BONUS", reason = "Admin Credit") {
    try {
      const numAmount = Number(amount);
      if (isNaN(numAmount) || numAmount <= 0) return { success: false, error: "Invalid credit amount" };

      const { data, error } = await supabase.rpc('admin_credit_user', {
        p_target_user_id: String(targetUserId),
        p_amount: numAmount,
        p_bucket: String(bucket).toLowerCase(),
        p_reason: String(reason || "Admin Credit")
      });

      if (error) return { success: false, error: error.message };
      if (!data?.success) return { success: false, error: data?.error || "Failed to credit user" };

      const newBalance = Number(data.new_balance || 0);
      notifyRealtimeSync({ totalCoins: newBalance });
      return { success: true, newBalance };
    } catch (err) {
      console.error("WalletEngine.adminCreditUser error:", err);
      return { success: false, error: err.message };
    }
  },

  /**
   * 🔒 Admin Set Balance — Atomic Supabase PostgreSQL RPC
   */
  async adminSetBalance(targetUserId, deposit, bonus, winnings, reason = "Admin Balance Overwrite") {
    try {
      const { data, error } = await supabase.rpc('admin_set_balance', {
        p_target_user_id: String(targetUserId),
        p_deposit: Number(deposit || 0),
        p_bonus: Number(bonus || 0),
        p_winnings: Number(winnings || 0),
        p_reason: String(reason || "Admin Balance Overwrite")
      });

      if (error) return { success: false, error: error.message };
      if (!data?.success) return { success: false, error: data?.error || "Failed to set balance" };

      const newBalance = Number(data.new_balance || 0);
      notifyRealtimeSync({ totalCoins: newBalance });
      return { success: true, newBalance };
    } catch (err) {
      console.error("WalletEngine.adminSetBalance error:", err);
      return { success: false, error: err.message };
    }
  },

  /**
   * 🔒 Admin Approve Payment — Atomic Supabase PostgreSQL RPC
   */
  async adminApprovePayment(paymentRequestId, targetUserId, amount, bucket = "DEPOSIT") {
    try {
      const res = await WalletEngine.adminCreditUser(targetUserId, amount, bucket, "Coins purchased via UPI/Payment");
      if (!res.success) return res;

      // Update payment_requests status in Supabase
      await supabase
        .from('payment_requests')
        .update({ status: 'Verified', processed_at: new Date().toISOString() })
        .eq('id', paymentRequestId);

      return res;
    } catch (err) {
      console.error("WalletEngine.adminApprovePayment error:", err);
      return { success: false, error: err.message };
    }
  },

  /**
   * 🔒 Admin Award Tournament Prize — Atomic Supabase PostgreSQL RPC
   */
  async adminAwardTournamentPrize(targetUserId, amount, tournamentId, tournamentTitle) {
    try {
      const numAmount = Number(amount);
      if (isNaN(numAmount) || numAmount <= 0) return { success: false, error: "Invalid prize amount" };

      const { data, error } = await supabase.rpc('admin_award_tournament_prize', {
        p_target_user_id: String(targetUserId),
        p_amount: numAmount,
        p_tournament_id: String(tournamentId),
        p_tournament_title: String(tournamentTitle)
      });

      if (error) return { success: false, error: error.message };
      if (!data?.success) return { success: false, error: data?.error || "Failed to award tournament prize" };

      const newBalance = Number(data.new_balance || 0);
      notifyRealtimeSync({ totalCoins: newBalance });
      return { success: true, newBalance };
    } catch (err) {
      console.error("WalletEngine.adminAwardTournamentPrize error:", err);
      return { success: false, error: err.message };
    }
  }
};
