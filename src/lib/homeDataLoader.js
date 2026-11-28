import { Banner, Tournament, Registration, MediaPost, User } from '@/api/entities';
import { db } from '@/api/firebaseClient';
import { collection, query, where, orderBy, limit, getDocs } from 'firebase/firestore';
import { rankVideosForUser } from '@/lib/videoRecommendationEngine';
import { isUserOnline } from '@/lib/utils';
import { prefetchChatMessages } from '@/lib/prefetchEngine';
import { formatDistanceToNow } from 'date-fns';
import seedTournaments from '@/data/seedTournaments.json';
import { prewarmImages, optimizeImageUrl, DEFAULT_FALLBACK_BANNER } from '@/lib/imageOptimizer';

const MASTER_CACHE_KEY = "bh_home_master_bundle_v6";
let _inFlightHomePromise = null;
let _lastHomeFetchTime = 0;
const HOME_BUNDLE_THROTTLE_MS = 20 * 1000; // 20-second throttle to absorb high-concurrency read floods

const DEFAULT_BANNERS = [
  {
    id: "default_banner_1",
    image_url: "https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=960&q=75",
    title: "BattleHub FF Esports",
    caption: "Daily Custom Tournaments & Cash Prizes",
    redirect_url: "/Tournaments"
  },
  {
    id: "default_banner_2",
    image_url: "https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=960&q=75",
    title: "Squad Scrims & Ranked Matches",
    caption: "Team up and dominate the battlegrounds",
    redirect_url: "/Tournaments"
  }
];

const formatMessageText = (msg) => {
  if (!msg) return "";
  if (typeof msg !== "string") return "New message";
  const lower = msg.toLowerCase();
  if (lower.includes('this message was deleted') || lower.includes('you deleted this message') || lower.includes('message deleted') || lower.includes('removed by admin') || msg.includes('🚫')) {
    return '🚫 This message was deleted';
  }
  if (msg.startsWith("https://res.cloudinary.com/") || msg.startsWith("https://d3chx8gzg76fvd.cloudfront.net/")) {
    if (msg.includes("/image/") || /.(jpe?g|png|webp|gif|svg)($|\?|::)/i.test(msg)) return "🖼️ Photo";
    if (msg.includes("/video/") || /.(mp4|mov|webm|m4v)($|\?|::)/i.test(msg)) return "🎥 Video";
    if (msg.includes("/raw/") || /.(pdf|doc|docx|zip)($|\?|::)/i.test(msg)) return "📄 Document";
    return "📎 Media";
  }
  if (msg.includes('::')) {
    if (/.(jpe?g|png|webp|gif|svg)($|\?|::)/i.test(msg)) return "🖼️ Photo";
    if (/.(mp4|mov|webm|m4v)($|\?|::)/i.test(msg)) return "🎥 Video";
    return "📄 Document";
  }
  if (msg.startsWith("http://") || msg.startsWith("https://")) return "🔗 Link";
  return msg.length > 50 ? msg.substring(0, 50) + "..." : msg;
};

const getTimeAgo = (timestamp) => {
  if (!timestamp) return "";
  const now = Date.now();
  const time = new Date(timestamp).getTime();
  if (isNaN(time)) return "";
  const diffSec = Math.floor((now - time) / 1000);
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay}d ago`;
};

export const isHomeActiveTournament = (t) => {
  if (!t || t.is_template === true || !t.title || !String(t.title).trim()) return false;
  const s = String(t.status || "").trim().toLowerCase();
  if (s === "completed" || s === "cancelled" || s === "ended") return false;
  return true;
};

export const getTournamentStatusRank = (status) => {
  const s = String(status || "").trim().toLowerCase();
  if (s === "live" || s === "ongoing") return 1;
  if (s.includes("open") || s === "upcoming") return 2;
  if (s.includes("close")) return 3;
  return 4;
};

export const isRegistrationOpen = (t) => {
  if (!t || t.is_template === true || !t.title || !String(t.title).trim()) return false;
  const s = String(t.status || "").trim().toLowerCase();
  if (
    s.includes("close") ||
    s === "live" ||
    s === "completed" ||
    s === "cancelled" ||
    s === "ended"
  ) {
    return false;
  }
  return s.includes("open") || s === "upcoming" || !t.status;
};

const _userCache = new Map();

/**
 * 0ms Synchronous Frame-0 Snapshot Hydration
 */
export function getMasterHomeSnapshot(userId) {
  try {
    const raw = localStorage.getItem(MASTER_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.tournaments) && parsed.tournaments.length > 0) {
        return {
          banners: Array.isArray(parsed.banners) && parsed.banners.length > 0 ? parsed.banners : DEFAULT_BANNERS,
          tournaments: parsed.tournaments,
          featuredRow1: Array.isArray(parsed.featuredRow1) ? parsed.featuredRow1 : [],
          featuredRow2: Array.isArray(parsed.featuredRow2) ? parsed.featuredRow2 : [],
          myRegistrations: Array.isArray(parsed.myRegistrations) ? parsed.myRegistrations : [],
          recentChats: Array.isArray(parsed.recentChats) ? parsed.recentChats : [],
          reels: Array.isArray(parsed.reels) ? parsed.reels : [],
          videos: Array.isArray(parsed.videos) ? parsed.videos : [],
          hasCache: true
        };
      }
    }
  } catch (e) {}

  // Frame-0: Clean Initial State without fake dummy flicker
  return {
    banners: DEFAULT_BANNERS,
    tournaments: [],
    activeTournaments: [],
    featuredRow1: [],
    featuredRow2: [],
    myRegistrations: [],
    recentChats: [],
    reels: [],
    videos: [],
    hasCache: false
  };
}

/**
 * Firebase Firestore Master Pipeline for PC
 */
export async function fetchMasterHomeBundle(user, forceRefresh = false) {
  const currentUserId = user?.id || null;
  const now = Date.now();

  // 1. Throttle protection: return cached snapshot if queried recently
  if (!forceRefresh && (now - _lastHomeFetchTime < HOME_BUNDLE_THROTTLE_MS)) {
    const cached = getMasterHomeSnapshot(currentUserId);
    if (cached && cached.hasCache && cached.tournaments && cached.tournaments.length > 0) {
      return cached;
    }
  }

  // 2. In-flight promise sharing: reuse active network request across concurrent calls
  if (_inFlightHomePromise) {
    return _inFlightHomePromise;
  }

  _inFlightHomePromise = (async () => {
    try {
      const bundle = await _executeMasterHomeFetch(user);
      _lastHomeFetchTime = Date.now();
      return bundle;
    } finally {
      _inFlightHomePromise = null;
    }
  })();

  return _inFlightHomePromise;
}

async function _executeMasterHomeFetch(user) {
  const currentUserId = user?.id || null;

  try {
    // 1. Parallel execution across Firebase Firestore
    const [bannersRes, tourneysRes, userRegsRes, mediaRes] = await Promise.all([
      Banner.filter({ active: true }, "order").catch(() => []),
      Tournament.list("-created_date", 40).catch(() => []),
      currentUserId 
        ? (async () => {
            try {
              const { supabase } = await import('@/lib/supabaseClient');
              const { data, error } = await supabase
                .from('registrations')
                .select('*')
                .or(`team_leader_id.eq.${currentUserId},user_id.eq.${currentUserId}`)
                .order('created_date', { ascending: false })
                .limit(30);
              if (!error && data && data.length > 0) return data;
              return await Registration.filter({ team_leader_id: currentUserId }, "-created_date", 30).catch(() => []);
            } catch (e) {
              return await Registration.filter({ team_leader_id: currentUserId }, "-created_date", 30).catch(() => []);
            }
          })()
        : Promise.resolve([]),
      MediaPost.list("-created_date", 15).catch(() => [])
    ]);

    // 2. Process Tournaments
    let rawTourneys = tourneysRes || [];

    // Ensure all registered tournaments are loaded so My Matches always has tournament details
    const myRegTids = (userRegsRes || []).map(r => r.tournament_id).filter(Boolean);
    const missingTids = myRegTids.filter(tid => !rawTourneys.some(t => String(t.id) === String(tid)));
    if (missingTids.length > 0) {
      try {
        const { supabase } = await import('@/lib/supabaseClient');
        const { data: missingTourneys } = await supabase
          .from('tournaments')
          .select('*')
          .in('id', missingTids);
        if (missingTourneys && missingTourneys.length > 0) {
          rawTourneys = [...missingTourneys, ...rawTourneys];
        }
      } catch (e) {}
    }

    const activeTournaments = rawTourneys
      .filter(isHomeActiveTournament)
      .sort((a, b) => {
        const rankA = getTournamentStatusRank(a.status);
        const rankB = getTournamentStatusRank(b.status);
        if (rankA !== rankB) return rankA - rankB;
        const prizeA = Number(a.prize_pool || 0);
        const prizeB = Number(b.prize_pool || 0);
        if (prizeB !== prizeA) return prizeB - prizeA;
        return new Date(b.created_date || 0) - new Date(a.created_date || 0);
      });

    const featuredRow1 = [];
    const featuredRow2 = [];
    activeTournaments.slice(0, 24).forEach((t, i) => {
      if (i % 2 === 0) featuredRow1.push(t);
      else featuredRow2.push(t);
    });

    // 3. Process Banners
    let banners = bannersRes || [];
    if (banners.length === 0) {
      const fallback = activeTournaments
        .filter(t => t.banner_url)
        .slice(0, 4)
        .map(t => ({
          id: t.id,
          image_url: optimizeImageUrl(t.banner_url, { width: 960, fallback: DEFAULT_FALLBACK_BANNER }),
          title: t.title,
          caption: `Prize Pool: ₹${(t.prize_pool || 0).toLocaleString()}`,
          redirect_url: `/TournamentDetail?id=${t.id}`
        }));
      banners = fallback.length > 0 ? fallback : DEFAULT_BANNERS;
    }

    // 4. Process User Registrations
    const myRegistrations = (userRegsRes || []).filter(
      r => r && r.status !== 'Cancelled' && !r.is_cancelled && r.status !== 'Withdrawn'
    );

    // 5. Process Media (Reels vs Videos)
    const allMedia = mediaRes || [];
    const reels = [];
    const videos = [];

    allMedia.forEach(m => {
      const isReel = m.type === "reel" || m.video_type === "reel" || m.video_type === "short" || (m.duration && Number(m.duration) < 90);
      if (isReel) reels.push(m);
      else videos.push(m);
    });

    // 6. Process Recent Chats
    let recentChats = [];
    if (currentUserId) {
      try {
        const { supabase } = await import('@/lib/supabaseClient');
        const { getAllUserIds } = await import('@/lib/utils');
        const myAliases = getAllUserIds(user, currentUserId);
        const resArr = await Promise.all(myAliases.map(id =>
          supabase
            .from('direct_chats')
            .select('*')
            .filter('participants', 'cs', `["${id}"]`)
            .order('last_message_timestamp', { ascending: false })
            .limit(3)
        ));
        const chatsMap = new Map();
        resArr.forEach(({ data }) => {
          (data || []).forEach(d => {
            if (d && d.id && !chatsMap.has(d.id)) chatsMap.set(d.id, d);
          });
        });
        const { getCanonicalUserId } = await import('@/lib/utils');
        const dedupedChats = [];
        const seenOther = new Set();
        const sortedChats = Array.from(chatsMap.values()).sort((a, b) => new Date(b.last_message_timestamp || 0) - new Date(a.last_message_timestamp || 0));
        for (const ch of sortedChats) {
          const parts = (ch.participants || []).filter(p => !myAliases.includes(p));
          const other = parts[0] || currentUserId;
          const key = (ch.id === `direct_${currentUserId}_${currentUserId}` || parts.length === 0) ? 'self_chat' : (getCanonicalUserId(other) || other);
          if (key && !seenOther.has(key)) {
            seenOther.add(key);
            dedupedChats.push(ch);
          }
        }
        const chats = dedupedChats.slice(0, 3);

        if (chats && chats.length > 0) {
          const otherUids = chats.map(c => {
            const parts = (c.participants || []).filter(p => p !== currentUserId);
            return parts[0] || currentUserId;
          });

          const { data: usersData } = await supabase
            .from('users')
            .select('id, ign, full_name, avatar_url, activity_status')
            .in('id', otherUids);

          const usersMap = {};
          (usersData || []).forEach(u => { usersMap[u.id] = u; });

          try { chats.forEach(c => { if (c.id) prefetchChatMessages(c.id); }); } catch(_) {}
          recentChats = chats.map(raw => {
            const participants = raw.participants || [];
            let otherUserId = participants.find((id) => id !== currentUserId);
            if (!otherUserId && raw.id.startsWith("direct_")) {
              const parts = raw.id.replace("direct_", "").split("_");
              otherUserId = parts.find((id) => id !== currentUserId);
            }
            const otherUser = usersMap[otherUserId];
            const friendName = otherUser?.ign || otherUser?.full_name || raw.last_sender_name || "Friend";
            const friendAvatar = otherUser?.avatar_url || `https://api.dicebear.com/7.x/identicon/svg?seed=${otherUserId}`;
            const isOnline = isUserOnline(otherUser);
            const latestTime = raw.last_message_timestamp;

            return {
              id: raw.id,
              otherUserId,
              title: friendName,
              dp: friendAvatar,
              isOnline,
              lastMessage: formatMessageText(raw.last_message),
              lastSender: raw.last_sender_name === (user?.ign || user?.full_name) ? "You" : friendName,
              rawTime: latestTime,
              timeAgo: getTimeAgo(latestTime),
              isUnread: ((raw.unread_counts?.[currentUserId] ?? raw[`unread_count_${currentUserId}`] ?? raw.unread_count) || 0) > 0,
              recipientUser: otherUser || {
                id: otherUserId,
                ign: friendName,
                full_name: friendName,
                avatar_url: friendAvatar,
                activity_status: isOnline ? "Online" : "Offline"
              }
            };
          });
        }
      } catch (e) {
        console.warn("fetch recentChats error:", e);
      }
    }

    const finalBundle = {
      banners,
      tournaments: rawTourneys,
      activeTournaments,
      featuredRow1,
      featuredRow2,
      myRegistrations,
      recentChats,
      reels: reels.slice(0, 16),
      videos: videos.slice(0, 16),
      hasCache: true
    };

    try {
      localStorage.setItem(MASTER_CACHE_KEY, JSON.stringify(finalBundle));
    } catch (e) {}

    // Prewarm top banners, featured tournament cards, and reel thumbnails in browser cache
    prewarmImages(banners.slice(0, 3).map(b => b.image_url), { width: 960, limit: 3 });
    prewarmImages(featuredRow1.slice(0, 4).map(t => t.banner_url), { width: 480, limit: 4 });
    prewarmImages(finalBundle.reels.slice(0, 3).map(r => r.thumbnail_url || r.media_urls?.[0]), { width: 480, limit: 3 });

    return finalBundle;
  } catch (err) {
    console.error("fetchMasterHomeBundle error:", err);
    return getMasterHomeSnapshot(currentUserId);
  }
}
