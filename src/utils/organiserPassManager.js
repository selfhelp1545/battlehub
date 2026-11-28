/**
 * BATTLEHUB ORGANISER PASS MANAGER
 * Banking-Level Strict Verification & Feature Matrix
 * (No prices displayed in-app; all purchases and pricing managed on official website)
 */

export const OFFICIAL_WEBSITE_PASS_URL = "https://battlehub.site/pricing";

export const ORGANISER_TIERS = {
  scrims: {
    id: "scrims",
    name: "Scrims Edition",
    durationDays: 30,
    maxTournamentsPerMonth: 180,
    maxTeamsPerTournament: 48,
    allowMultiGroup: false,
    allowCsvExport: true,
    allowBracketGenerator: false,
    allowAiInsights: false,
    payoutSpeed: "48 Hours",
    roomNotification: "Secure In-App",
    badge: "Scrims Host",
    badgeColor: "text-amber-500 border-amber-500/30 bg-amber-500/10",
    features: [
      { text: "Host up to 180 Tournaments / Month", included: true },
      { text: "Secure Room ID & Pass Dispatch", included: true },
      { text: "Report & Ban Teams Management", included: true },
      { text: "Player Slot Locking & Roster Archive", included: true },
      { text: "100% Ad-Free Experience", included: true },
      { text: "Multi-Stage League Qualifiers", included: false },
      { text: "BattleHub AI Analysis Suite", included: false },
      { text: "Automatic Bracket Generator", included: false },
    ]
  },
  league: {
    id: "league",
    name: "League Edition",
    durationDays: 30,
    maxTournamentsPerMonth: 300,
    maxTeamsPerTournament: 96,
    allowMultiGroup: true,
    allowCsvExport: true,
    allowBracketGenerator: false,
    allowAiInsights: false,
    payoutSpeed: "24 Hours",
    roomNotification: "Instant Push Notifications",
    badge: "League Host",
    badgeColor: "text-blue-400 border-blue-500/30 bg-blue-500/10",
    popular: true,
    features: [
      { text: "Host up to 300 Tournaments / Month", included: true },
      { text: "Multi-Stage League (Qualifiers ➔ Finals)", included: true },
      { text: "Multi-Match Aggregated Points Math", included: true },
      { text: "Room Credentials Push Notifications", included: true },
      { text: "Automated Direct Prize Disbursal", included: true },
      { text: "Player Roster CSV Export", included: true },
      { text: "Featured Live Stream on Homepage", included: true },
      { text: "BattleHub AI Analysis Suite", included: false },
    ]
  },
  championship: {
    id: "championship",
    name: "Championship Edition",
    durationDays: 30,
    maxTournamentsPerMonth: 999999, // Unlimited
    maxTeamsPerTournament: 10000,
    allowMultiGroup: true,
    allowCsvExport: true,
    allowBracketGenerator: true,
    allowAiInsights: true,
    payoutSpeed: "Instant VIP (2 Hours)",
    roomNotification: "Multi-Channel Instant Alerts",
    badge: "Championship Host (VIP)",
    badgeColor: "text-amber-300 border-amber-400/40 bg-amber-400/10",
    features: [
      { text: "UNLIMITED Esports Tournaments Hosting", included: true },
      { text: "Full Championship League (1,000+ Teams)", included: true },
      { text: "Automatic Smart Bracket Generator", included: true },
      { text: "Full BattleHub AI Analysis & Insights", included: true },
      { text: "Promote Tournaments in Reels Section", included: true },
      { text: "Automated Direct Prize Disbursal", included: true },
      { text: "Player Roster CSV Export & Slot Locking", included: true },
      { text: "Direct 24/7 VIP Host Team Support", included: true },
    ]
  }
};

// Aliases for compatibility
ORGANISER_TIERS.starter = ORGANISER_TIERS.scrims;
ORGANISER_TIERS.standard = ORGANISER_TIERS.league;
ORGANISER_TIERS.pro = ORGANISER_TIERS.championship;

/**
 * Strict Verification: Checks if the user has an active, non-expired pass.
 * Returns { isValid, isExpired, tier, limits, daysLeft, expiresAt, planName, reason }
 */
export const verifyOrganiserPass = (user) => {
  if (!user || !user.id) {
    return {
      isValid: false,
      isExpired: false,
      tier: null,
      limits: null,
      daysLeft: 0,
      expiresAt: null,
      planName: null,
      reason: "User not logged in."
    };
  }

  // 1. System Admins have permanent verified Pro access
  if (user.role === 'admin') {
    return {
      isValid: true,
      isExpired: false,
      tier: 'championship',
      limits: ORGANISER_TIERS.championship,
      daysLeft: 999,
      expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      planName: "Administrator Verified",
      reason: "Administrator Access"
    };
  }

  const sub = user.organiser_subscription || user.subscription;

  // 2. Strict Subscription Object Check
  if (!sub || typeof sub !== 'object') {
    // Check if user has legacy is_organiser flag without subscription object
    if (user.is_organiser && !user.organiser_tier) {
      return {
        isValid: true,
        isExpired: false,
        tier: 'scrims',
        limits: ORGANISER_TIERS.scrims,
        daysLeft: 30,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        planName: "Verified Organiser",
        reason: "Legacy Organiser Access"
      };
    }

    return {
      isValid: false,
      isExpired: false,
      tier: null,
      limits: null,
      daysLeft: 0,
      expiresAt: null,
      planName: null,
      reason: "No active Organiser Pass found. Purchase a pass on our website to access host features."
    };
  }

  // 3. Status Check
  if (sub.status !== 'active') {
    return {
      isValid: false,
      isExpired: sub.status === 'expired',
      tier: null,
      limits: null,
      daysLeft: 0,
      expiresAt: null,
      planName: sub.plan_name || sub.planName || null,
      reason: sub.status === 'expired' 
        ? "Your Organiser Pass has expired. Please renew on our website."
        : `Subscription status is ${sub.status || "inactive"}.`
    };
  }

  // 4. Expiration Timestamp Check
  const expDateStr = sub.expires_at || sub.expiresAt;
  if (!expDateStr) {
    return {
      isValid: false,
      isExpired: true,
      tier: null,
      limits: null,
      daysLeft: 0,
      expiresAt: null,
      planName: null,
      reason: "Subscription validity timestamp is missing."
    };
  }

  const expiryTime = new Date(expDateStr).getTime();
  const now = Date.now();

  if (isNaN(expiryTime) || expiryTime <= now) {
    return {
      isValid: false,
      isExpired: true,
      tier: sub.tier || sub.planId || 'scrims',
      limits: null,
      daysLeft: 0,
      expiresAt: new Date(expiryTime),
      planName: sub.plan_name || sub.planName || "Organiser Pass",
      reason: "Your Organiser Pass has expired. Please renew on our website."
    };
  }

  const daysLeft = Math.max(0, Math.ceil((expiryTime - now) / (1000 * 60 * 60 * 24)));
  const tierKey = (sub.tier || sub.planId || user.organiser_tier || 'scrims').toLowerCase();
  const limits = ORGANISER_TIERS[tierKey] || ORGANISER_TIERS.scrims;

  return {
    isValid: true,
    isExpired: false,
    tier: tierKey,
    limits,
    daysLeft,
    expiresAt: new Date(expiryTime),
    planName: sub.plan_name || sub.planName || limits.name,
    reason: "Active Organiser Pass Verified"
  };
};

/**
 * Feature Gate: Checks whether a user has permission to use a specific feature
 */
export const checkFeatureAccess = (user, featureKey) => {
  const verification = verifyOrganiserPass(user);
  if (!verification.isValid) {
    return {
      allowed: false,
      reason: verification.reason || "Organiser Pass required"
    };
  }

  const limits = verification.limits || ORGANISER_TIERS.scrims;

  switch (featureKey) {
    case 'multi_group':
      return {
        allowed: Boolean(limits.allowMultiGroup),
        reason: limits.allowMultiGroup 
          ? "Allowed" 
          : "Multi-Group format requires League or Championship Edition."
      };

    case 'csv_export':
      return {
        allowed: Boolean(limits.allowCsvExport),
        reason: limits.allowCsvExport 
          ? "Allowed" 
          : "Player CSV export requires League or Championship Edition."
      };

    case 'bracket_generator':
      return {
        allowed: Boolean(limits.allowBracketGenerator),
        reason: limits.allowBracketGenerator 
          ? "Allowed" 
          : "Automatic Bracket Generator requires Championship Edition."
      };

    case 'ai_insights':
      return {
        allowed: Boolean(limits.allowAiInsights),
        reason: limits.allowAiInsights 
          ? "Allowed" 
          : "AI Host Insights requires Championship Edition."
      };

    default:
      return { allowed: true, reason: "Allowed" };
  }
};
