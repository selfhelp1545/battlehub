/**
 * BATTLEHUB Intelligent Video Recommendation Engine (v1.0)
 * 
 * Provides YouTube / Instagram Reels style personalized ranking:
 * 1. Extracts video features: Game (BGMI, Free Fire, CODM, Valorant), Category (clutch, sniper, funny, etc.), Creator ID.
 * 2. Tracks user taste dynamically: Watch completion rate, loops, likes, saves, shares, and quick skips.
 * 3. Smart Ranking: Combines User Affinity + Platform Engagement + Freshness + Verified Boost - Repeated Watch Penalty.
 * 4. 80/20 Rule: 80% personalized taste matching + 20% fresh viral exploration to prevent filter bubbles.
 * 5. Cold-Start Handling: High-engagement verified videos for brand new users.
 */

const STORAGE_KEY_PREFIX = "bh_video_taste_v1_";

// Extract feature signals from video metadata
export function extractVideoFeatures(post) {
  if (!post) {
    return {
      game: "ALL_GAMES",
      categories: [],
      creatorId: "",
      duration: 0,
      views: 0,
      likesCount: 0,
      isVerified: false
    };
  }

  const text = [
    post.title || "",
    post.description || "",
    Array.isArray(post.tags) ? post.tags.join(" ") : (post.tags || ""),
    post.game || "",
    post.category || ""
  ].join(" ").toLowerCase();

  // Detect game
  let detectedGame = (post.game || "").toUpperCase().replace(/\s+/g, "_");
  if (!detectedGame || detectedGame === "OTHER" || detectedGame === "ALL") {
    if (/bgmi|battleground|battlegrounds|pubg|erangel|miramar|sanhok|livik/i.test(text)) {
      detectedGame = "BGMI";
    } else if (/freefire|free\s*fire|\bff\b|ffmax|garena|bermuda|purgatory|booyah/i.test(text)) {
      detectedGame = "FREE_FIRE";
    } else if (/codm|call\s*of\s*duty|warzone/i.test(text)) {
      detectedGame = "CODM";
    } else if (/valorant|valo|riot\s*games/i.test(text)) {
      detectedGame = "VALORANT";
    } else {
      detectedGame = "ALL_GAMES";
    }
  }

  // Detect categories / tags
  const categories = [];
  if (/clutch|1v4|1v3|1v2|solo\s*vs\s*squad|montage|rusher|aggressive|spray|recoil/i.test(text)) {
    categories.push("clutch");
  }
  if (/sniper|awm|m24|kar98|headshot|one\s*tap|onetap|quick\s*scope/i.test(text)) {
    categories.push("sniper");
  }
  if (/funny|comedy|meme|prank|voice\s*chat|random\s*team|troll|lol|fail|fun/i.test(text)) {
    categories.push("funny");
  }
  if (/tournament|scrim|scrims|custom\s*room|esports|e-sports|pmgc|bmsl|pmco|final|championship/i.test(text)) {
    categories.push("tournament");
  }
  if (/tips|tricks|settings|sensitivity|gyro|controls|guide|tutorial/i.test(text)) {
    categories.push("tips");
  }
  if (/highlight|highlights|gameplay|mvp|chicken\s*dinner/i.test(text)) {
    categories.push("highlights");
  }

  const creatorId = post.user_id || post.author_id || post.channel_id || "";
  const views = Number(post.views || post.views_count || 0);
  const likesCount = Array.isArray(post.likes) ? post.likes.length : Number(post.likes_count || 0);
  const isVerified = Boolean(
    post.is_verified ||
    post.verified ||
    post.channel_verified ||
    post.author_is_verified ||
    post.channel_is_verified ||
    post.author_role === "admin"
  );

  return {
    game: detectedGame,
    categories,
    creatorId,
    duration: Number(post.duration || 0),
    views,
    likesCount,
    isVerified
  };
}

// Get user taste profile from localStorage
export function getUserTaste(userId) {
  const key = `${STORAGE_KEY_PREFIX}${userId || "anon"}`;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        return {
          games: parsed.games || {},
          categories: parsed.categories || {},
          creators: parsed.creators || {},
          watchHistory: parsed.watchHistory || {},
          totalInteractions: Number(parsed.totalInteractions || 0),
          lastUpdated: Number(parsed.lastUpdated || Date.now())
        };
      }
    }
  } catch (e) {}

  return {
    games: {},
    categories: {},
    creators: {},
    watchHistory: {},
    totalInteractions: 0,
    lastUpdated: Date.now()
  };
}

// Save user taste profile
export function saveUserTaste(userId, taste) {
  const key = `${STORAGE_KEY_PREFIX}${userId || "anon"}`;
  try {
    taste.lastUpdated = Date.now();
    localStorage.setItem(key, JSON.stringify(taste));
  } catch (e) {}
}

/**
 * Record an explicit or implicit user interaction with a video
 * @param {string} userId - Current user ID or 'anon'
 * @param {object} post - Media post object
 * @param {string} action - 'watch' | 'like' | 'unlike' | 'save' | 'unsave' | 'share' | 'skip'
 * @param {object} meta - { percentage, duration, watchedSeconds }
 */
export function recordVideoInteraction(userId, post, action, meta = {}) {
  if (!post || !post.id) return;

  const taste = getUserTaste(userId);
  const features = extractVideoFeatures(post);

  let gameDelta = 0;
  let categoryDelta = 0;
  let creatorDelta = 0;

  if (action === "watch") {
    const percentage = Number(meta.percentage || 0);
    const watchedSeconds = Number(meta.watchedSeconds || 0);

    // Save watch history record
    taste.watchHistory[post.id] = {
      percentage: Math.max(percentage, taste.watchHistory[post.id]?.percentage || 0),
      lastSeen: Date.now(),
      completed: percentage >= 85 || taste.watchHistory[post.id]?.completed || false
    };

    if (percentage >= 150) {
      // User looped the reel! Strongest positive signal
      gameDelta = 6;
      categoryDelta = 5;
      creatorDelta = 4;
      taste.totalInteractions += 2;
    } else if (percentage >= 60 || watchedSeconds >= 20) {
      // Watched majority of video
      gameDelta = 4;
      categoryDelta = 3;
      creatorDelta = 2;
      taste.totalInteractions += 1;
    }
  } else if (action === "like") {
    gameDelta = 4;
    categoryDelta = 3;
    creatorDelta = 3;
    taste.totalInteractions += 1;
  } else if (action === "save") {
    gameDelta = 3;
    categoryDelta = 3;
    creatorDelta = 2;
    taste.totalInteractions += 1;
  } else if (action === "share") {
    gameDelta = 5;
    categoryDelta = 4;
    creatorDelta = 4;
    taste.totalInteractions += 2;
  } else if (action === "skip") {
    // Quick skip within 2-3 seconds indicates lack of interest
    const watchedSeconds = Number(meta.watchedSeconds || 0);
    if (watchedSeconds <= 3) {
      gameDelta = -2;
      categoryDelta = -2;
      taste.totalInteractions += 1;
    }
  }

  // Apply delta to game
  if (features.game && features.game !== "ALL_GAMES" && gameDelta !== 0) {
    const current = taste.games[features.game] || 0;
    taste.games[features.game] = Math.max(0, current + gameDelta);
  }

  // Apply delta to categories
  if (categoryDelta !== 0 && features.categories.length > 0) {
    for (const cat of features.categories) {
      const current = taste.categories[cat] || 0;
      taste.categories[cat] = Math.max(0, current + categoryDelta);
    }
  }

  // Apply delta to creator
  if (features.creatorId && creatorDelta !== 0) {
    const current = taste.creators[features.creatorId] || 0;
    taste.creators[features.creatorId] = Math.max(0, current + creatorDelta);
  }

  // Trim watchHistory map to prevent localStorage bloat (keep latest 100)
  const historyEntries = Object.entries(taste.watchHistory);
  if (historyEntries.length > 100) {
    historyEntries.sort((a, b) => (b[1]?.lastSeen || 0) - (a[1]?.lastSeen || 0));
    taste.watchHistory = Object.fromEntries(historyEntries.slice(0, 100));
  }

  saveUserTaste(userId, taste);
}

/**
 * Calculates a dynamic recommendation score for a post given the user's taste profile
 */
export function scoreVideo(post, userTaste) {
  const features = extractVideoFeatures(post);

  // 1. Platform engagement score (views + likes ratio)
  const views = features.views;
  const likes = features.likesCount;
  const engagementRatio = views > 0 ? (likes / views) : 0;
  const engagementBonus = Math.min(views * 0.004 + likes * 0.04 + engagementRatio * 8, 14);

  // 2. Verified BattleHub creator bonus
  const verifiedBonus = features.isVerified ? 7 : 0;

  // 3. Recency bonus (fresher videos get naturally boosted)
  let recencyBonus = 0;
  try {
    const postDate = new Date(post.created_date || post.created_at || 0).getTime();
    if (postDate > 0) {
      const daysOld = (Date.now() - postDate) / (1000 * 60 * 60 * 24);
      recencyBonus = Math.max(0, 8 - daysOld * 0.8);
    }
  } catch (e) {}

  // Cold-Start: if user has no taste profile yet, use engagement + verified + recency
  if (!userTaste || userTaste.totalInteractions === 0) {
    return verifiedBonus + engagementBonus + recencyBonus;
  }

  // 4. Personalized Game match (weight 4.0)
  const gameScore = (userTaste.games?.[features.game] || 0) * 4.0;

  // 5. Personalized Category match (weight 2.5)
  let categoryScore = 0;
  for (const cat of features.categories) {
    categoryScore += (userTaste.categories?.[cat] || 0) * 2.5;
  }

  // 6. Personalized Creator affinity (weight 2.0)
  const creatorScore = features.creatorId ? (userTaste.creators?.[features.creatorId] || 0) * 2.0 : 0;

  // 7. Repeated watch penalty: if watched recently, push it down so user gets fresh content
  let repeatPenalty = 0;
  const pastWatch = userTaste.watchHistory?.[post.id];
  if (pastWatch && pastWatch.completed) {
    const hoursSince = (Date.now() - (pastWatch.lastSeen || 0)) / (1000 * 60 * 60);
    if (hoursSince < 24) {
      repeatPenalty = 30; // Strong penalty within 24 hours
    } else if (hoursSince < 72) {
      repeatPenalty = 12;
    }
  }

  const personalScore = gameScore + categoryScore + creatorScore;

  return personalScore + verifiedBonus + engagementBonus + recencyBonus - repeatPenalty;
}

/**
 * Main Entry Point: Ranks an array of videos/reels tailored to the user's taste
 * @param {Array} posts - Array of video / reel posts
 * @param {string} userId - Current user ID or null
 * @param {object} options - Optional config { applyExploration: true }
 * @returns {Array} Ranked array of posts
 */
export function rankVideosForUser(posts, userId, options = {}) {
  if (!Array.isArray(posts) || posts.length <= 1) return posts || [];

  const userTaste = getUserTaste(userId);

  // Calculate score for each post
  const scored = posts.map(post => ({
    post,
    score: scoreVideo(post, userTaste)
  }));

  // Sort descending by score
  scored.sort((a, b) => b.score - a.score);

  // 80/20 Rule: 80% Personalized Taste + 20% Fresh Viral Exploration
  if (userTaste.totalInteractions >= 3 && scored.length >= 6 && options.applyExploration !== false) {
    const topCount = Math.ceil(scored.length * 0.8);
    const topPicks = scored.slice(0, topCount).map(s => s.post);
    const exploreCandidates = scored.slice(topCount);

    // Sort exploration candidates by recency & verified status
    exploreCandidates.sort((a, b) => {
      const timeA = new Date(a.post.created_date || a.post.created_at || 0).getTime();
      const timeB = new Date(b.post.created_date || b.post.created_at || 0).getTime();
      return timeB - timeA;
    });

    // Interleave 1 exploration video every 4 personalized videos
    const finalFeed = [];
    let exploreIdx = 0;
    for (let i = 0; i < topPicks.length; i++) {
      finalFeed.push(topPicks[i]);
      if ((i + 1) % 4 === 0 && exploreIdx < exploreCandidates.length) {
        finalFeed.push(exploreCandidates[exploreIdx].post);
        exploreIdx++;
      }
    }

    while (exploreIdx < exploreCandidates.length) {
      finalFeed.push(exploreCandidates[exploreIdx].post);
      exploreIdx++;
    }

    return finalFeed;
  }

  return scored.map(s => s.post);
}
