import { Tournament } from "@/entities/Tournament";
import { User } from "@/entities/User";
import { cacheGet, cacheSet } from "@/lib/cache";
import { supabase } from "@/lib/supabaseClient";
import { localChatDB } from "@/lib/localChatDB";

const prefetchedTimes = new Map();

// In-Memory Fast Cache Bus
if (typeof window !== 'undefined' && !window.__BH_PREFETCH_BUS__) {
  window.__BH_PREFETCH_BUS__ = new Map();
}
const prefetchBus = typeof window !== 'undefined' && window.__BH_PREFETCH_BUS__ 
  ? window.__BH_PREFETCH_BUS__ 
  : new Map();

/**
 * High-performance tab pre-fetcher.
 * Runs on hover/pointer-down or idle ticks to ensure destination screen loads in 0ms.
 */
export function prefetchTabData(tabName) {
  if (!tabName) return;
  const now = Date.now();
  const last = prefetchedTimes.get(tabName) || 0;
  // Deduplicate: don't refetch the same tab within 25 seconds
  if (now - last < 25000) return;
  prefetchedTimes.set(tabName, now);

  try {
    if (tabName === "Play" || tabName === "Tournaments") {
      const cached = cacheGet('tournaments_list');
      if (!cached) {
        supabase
          .from('tournaments')
          .select('*')
          .order('created_date', { ascending: false })
          .limit(150)
          .then(({ data }) => {
            if (data && data.length > 0) {
              cacheSet('tournaments_list', data, 5 * 60 * 1000);
              prefetchBus.set('tournaments', data);
              try {
                sessionStorage.setItem('battlehub_tournaments_cache_v2', JSON.stringify(data));
              } catch (e) {}
            }
          })
          .catch(() => {});
      }
    } else if (tabName === "Hub" || tabName === "Profile") {
      User.me().then(async (u) => {
        if (u && u.id) {
          prefetchBus.set('profile', u);
          try {
            localStorage.setItem('bh_cached_profile_v2', JSON.stringify(u));
          } catch (e) {}

          // 1. Preload avatar image into browser HTTP cache
          const avatarUrl = u.avatar_url || (u.email === 'shopecdiv@gmail.com' ? 'https://ldyipboiekatotlhmyxh.supabase.co/storage/v1/object/public/media/avatars/shopecdiv.png' : null);
          if (avatarUrl && typeof window !== 'undefined' && window.Image) {
            try {
              const img = new Image();
              img.src = avatarUrl;
            } catch(e) {}
          }

          // 2. Pre-warm social stats (Followers, Following, Friends, Likes) AND their user lists for 0ms Drawer displays
          const pIdArray = [u.id, u.auth_id].filter(Boolean);
          const friendOr = pIdArray.map(id => `user_id.eq.${id},friend_id.eq.${id}`).join(',');
          const followersOr = pIdArray.map(id => `following_id.eq.${id}`).join(',');
          const followingOr = pIdArray.map(id => `follower_id.eq.${id}`).join(',');
          const likesOr = pIdArray.map(id => `target_id.eq.${id}`).join(',');

          try {
            const [friendshipsRes, followersRes, followingRes, likesRes] = await Promise.all([
              supabase.from('friendships').select('id, user_id, friend_id').or(friendOr).eq('status', 'accepted'),
              supabase.from('followers').select('id, follower_id').or(followersOr),
              supabase.from('followers').select('id, following_id').or(followingOr),
              supabase.from('profile_likes').select('id, sender_id').or(likesOr)
            ]);

            const pIds = new Set(pIdArray);
            const uniqueFriends = new Set();
            (friendshipsRes.data || []).forEach(f => {
              const otherId = pIds.has(f.user_id) ? f.friend_id : f.user_id;
              if (otherId && !pIds.has(otherId)) uniqueFriends.add(otherId);
            });

            const uniqueFollowers = new Set();
            (followersRes.data || []).forEach(f => {
              if (f.follower_id && !pIds.has(f.follower_id)) uniqueFollowers.add(f.follower_id);
            });

            const uniqueFollowing = new Set();
            (followingRes.data || []).forEach(f => {
              if (f.following_id && !pIds.has(f.following_id)) uniqueFollowing.add(f.following_id);
            });

            const uniqueLikes = new Set();
            (likesRes.data || []).forEach(l => {
              if (l.sender_id && !pIds.has(l.sender_id)) {
                uniqueLikes.add(l.sender_id);
              }
            });

            const stats = {
              friendsCount: uniqueFriends.size,
              followersCount: uniqueFollowers.size,
              followingCount: uniqueFollowing.size,
              likesCount: uniqueLikes.size,
              hasLiked: false,
              updatedAt: Date.now()
            };

            localStorage.setItem(`bh_social_stats_v3_${u.id}`, JSON.stringify(stats));
            localStorage.setItem(`bh_social_stats_${u.id}`, JSON.stringify(stats));
            localStorage.setItem(`bh_hdr_friends_${u.id}`, String(stats.friendsCount));
            localStorage.setItem(`bh_hdr_followers_${u.id}`, String(stats.followersCount));
            localStorage.setItem(`bh_hdr_following_${u.id}`, String(stats.followingCount));
            localStorage.setItem(`bh_hdr_friends_me`, String(stats.friendsCount));
            localStorage.setItem(`bh_hdr_followers_me`, String(stats.followersCount));
            localStorage.setItem(`bh_hdr_following_me`, String(stats.followingCount));

            // Pre-warm FriendsDrawer & FollowersDrawer User lists for 0ms instant display!
            const allTargetUserIds = Array.from(new Set([...uniqueFriends, ...uniqueFollowers, ...uniqueFollowing])).slice(0, 50);
            if (allTargetUserIds.length > 0) {
              const cleanIds = allTargetUserIds.map(id => String(id).replace(/[(),]/g, ''));
              supabase
                .from('users')
                .select('id, auth_id, ign, full_name, avatar_url, activity_status, role, game_uid, unique_id')
                .or(`id.in.(${cleanIds.join(',')}),auth_id.in.(${cleanIds.join(',')})`)
                .then(({ data: usersData }) => {
                  if (usersData && usersData.length > 0) {
                    const uMap = new Map();
                    usersData.forEach(ud => {
                      const enriched = {
                        ...ud,
                        name: ud.ign || ud.full_name,
                        is_verified: ud.role === 'admin' || (ud.ign && ud.ign.toUpperCase().includes('ADMIN')) || ud.role === 'organiser'
                      };
                      if (ud.id) uMap.set(ud.id, enriched);
                      if (ud.auth_id) uMap.set(ud.auth_id, enriched);
                    });

                    // Pre-warm Friends list for 0ms FriendsDrawer
                    const friendsArray = Array.from(uniqueFriends).map(fid => {
                      const otherUser = uMap.get(fid) || { id: fid, ign: 'Player', full_name: 'Player', avatar_url: '' };
                      const isOnline = otherUser.activity_status === 'In Match' ? 'IN_MATCH' : (otherUser.activity_status === 'Online' ? 'ONLINE' : 'OFFLINE');
                      return {
                        id: `fr_${fid}`,
                        friendId: fid,
                        otherUser,
                        richStatus: isOnline
                      };
                    });
                    if (friendsArray.length > 0) {
                      try {
                        localStorage.setItem(`bh_friends_cache_${u.id}`, JSON.stringify(friendsArray));
                        localStorage.setItem(`bh_friends_cache_${u.id}_ver`, 'v3');
                        localStorage.setItem(`bh_friends_cache_me`, JSON.stringify(friendsArray));
                        localStorage.setItem(`bh_friends_cache_me_ver`, 'v3');
                        prefetchBus.set(`friends_${u.id}`, friendsArray);
                      } catch {}
                    }

                    // Pre-warm Followers list for 0ms FollowersDrawer
                    const followersArray = Array.from(uniqueFollowers).map(fid => {
                      return uMap.get(fid) || { id: fid, ign: 'Player', full_name: 'Player', avatar_url: '' };
                    });
                    try {
                      localStorage.setItem(`bh_followers_cache_${u.id}`, JSON.stringify(followersArray));
                      localStorage.setItem(`bh_followers_cache_${u.id}_ver`, 'v3');
                      localStorage.setItem(`bh_followers_cache_me`, JSON.stringify(followersArray));
                      localStorage.setItem(`bh_followers_cache_me_ver`, 'v3');
                    } catch {}

                    // Pre-warm Following list for 0ms FollowersDrawer
                    const followingArray = Array.from(uniqueFollowing).map(fid => {
                      return uMap.get(fid) || { id: fid, ign: 'Player', full_name: 'Player', avatar_url: '' };
                    });
                    try {
                      localStorage.setItem(`bh_following_cache_${u.id}`, JSON.stringify(followingArray));
                      localStorage.setItem(`bh_following_cache_${u.id}_ver`, 'v3');
                      localStorage.setItem(`bh_following_cache_me`, JSON.stringify(followingArray));
                      localStorage.setItem(`bh_following_cache_me_ver`, 'v3');
                    } catch {}
                  }
                })
                .catch(() => {});
            }
          } catch (e) {}

          // 3. Pre-warm wallet and diamond balances
          try {
            const { data: wData } = await supabase
              .from('wallets')
              .select('id, user_id, bh_coin_balance, diamond_balance')
              .or(`user_id.eq.${u.id},id.eq.${u.id}`)
              .limit(1);
            if (wData && wData.length > 0) {
              const w = wData[0];
              localStorage.setItem('bh_wallet_cache_v2', JSON.stringify({
                coins: Number(w.bh_coin_balance || 0),
                diamonds: Number(w.diamond_balance || 0),
                updatedAt: Date.now()
              }));
            }
          } catch(e) {}

          // 4. Pre-warm user groups for 0ms instant display in "My Groups"
          try {
            const filterOr = u.auth_id ? `admin_id.eq.${u.id},admin_id.eq.${u.auth_id}` : `admin_id.eq.${u.id}`;
            const [adminRes, recentRes] = await Promise.all([
              supabase.from('user_groups').select('*').or(filterOr).limit(50),
              supabase.from('user_groups').select('*').order('created_at', { ascending: false }).limit(60)
            ]);
            const gMap = new Map();
            (adminRes.data || []).forEach(g => gMap.set(g.id, g));
            (recentRes.data || []).forEach(g => {
              if (pIds.has(g.admin_id) || (Array.isArray(g.members) && g.members.some(m => pIds.has(m)))) {
                gMap.set(g.id, g);
              }
            });
            const myGroups = Array.from(gMap.values());
            if (myGroups.length > 0) {
              localStorage.setItem(`bh_cached_user_groups_${u.id}`, JSON.stringify(myGroups));
              localStorage.setItem(`bh_cached_user_groups_me`, JSON.stringify(myGroups));
              myGroups.forEach(g => {
                localStorage.setItem(`bh_active_group_${g.id}`, JSON.stringify(g));
              });

              // Pre-warm top groups' latest messages into cache for 0ms chat opening
              const topGroupIds = myGroups.slice(0, 3).map(g => g.id);
              supabase
                .from('group_chat_messages')
                .select('*')
                .in('group_id', topGroupIds)
                .order('created_at', { ascending: false })
                .limit(90)
                .then(({ data: topMsgs }) => {
                  if (topMsgs && topMsgs.length > 0) {
                    topGroupIds.forEach(gid => {
                      const gMsgs = topMsgs.filter(m => m.group_id === gid).reverse();
                      if (gMsgs.length > 0) {
                        try {
                          sessionStorage.setItem(`chat_cache_group_${gid}`, JSON.stringify(gMsgs));
                          sessionStorage.setItem(`chat_cache_${gid}`, JSON.stringify(gMsgs));
                        } catch {}
                      }
                    });
                  }
                })
                .catch(() => {});

              // Pre-warm top direct chats' latest messages into cache for 0ms chat opening
              supabase
                .from('direct_chats')
                .select('*')
                .filter('participants', 'cs', `["${u.id}"]`)
                .order('last_message_timestamp', { ascending: false })
                .limit(4)
                .then(({ data: dcList }) => {
                  if (dcList && dcList.length > 0) {
                    dcList.forEach(dc => {
                      if (dc.id) prefetchChatMessages(dc.id);
                    });
                  }
                })
                .catch(() => {});
            }
          } catch (e) {}
        }
      }).catch(() => {});
    } else if (tabName === "Explore" || tabName === "MediaFeed") {
      supabase
        .from('media_posts')
        .select('*')
        .eq('status', 'published')
        .order('created_date', { ascending: false })
        .limit(40)
        .then(({ data }) => {
          if (data && data.length > 0) {
            const safePosts = data.map(p => ({
              ...p,
              video_url: (typeof p?.video_url === 'string' && p.video_url.startsWith('data:') && p.video_url.length > 2048) ? '' : p?.video_url,
              thumbnail_url: (typeof p?.thumbnail_url === 'string' && p.thumbnail_url.startsWith('data:') && p.thumbnail_url.length > 2048) ? '' : p?.thumbnail_url,
            }));
            prefetchBus.set('media_posts', safePosts);
            try {
              sessionStorage.setItem('bh_media_posts_cache_v2', JSON.stringify(safePosts.slice(0, 15)));
            } catch {}
          }
        })
        .catch(() => {});

      // Also pre-warm community posts (pinned + newest first) unless Community is active or recently fetched
      const onCommunityPage = typeof window !== 'undefined' && window.location.pathname.toLowerCase().includes('community');
      const recentlyFetched = typeof window !== 'undefined' && (Date.now() - (window.__BH_COMMUNITY_FETCHED_AT__ || 0) < 25000);
      if (!onCommunityPage && !recentlyFetched && (typeof window === 'undefined' || !window.__BH_BOOT_COMMUNITY_PROMISE__)) {
        supabase
          .from('community_posts')
          .select('*')
          .order('created_date', { ascending: false })
          .limit(30)
          .then(({ data }) => {
            if (data && data.length > 0) {
              const sorted = [...data].sort((a, b) => {
                if (a.is_pinned && !b.is_pinned) return -1;
                if (!a.is_pinned && b.is_pinned) return 1;
                return new Date(b.created_date || 0) - new Date(a.created_date || 0);
              });
              try {
                sessionStorage.setItem('bh_community_posts_cache', JSON.stringify(sorted));
                localStorage.setItem('bh_community_posts_cache', JSON.stringify(sorted));
                prefetchBus.set('community_posts', sorted);
              } catch (e) {}
            }
          })
          .catch(() => {});
      }
    } else if (tabName === "Home") {
      supabase
        .from('tournaments')
        .select('*')
        .order('created_date', { ascending: false })
        .limit(30)
        .then(({ data }) => {
          if (data && data.length > 0) {
            try {
              sessionStorage.setItem('t_home_cache', JSON.stringify(data));
            } catch (e) {}
          }
        })
        .catch(() => {});
    }
  } catch (e) {}
}

/**
 * Pre-cache individual tournament preview & full data (matches, registrations)
 * Triggered on pointer-enter / touch-start of tournament cards for 0ms instant detail view!
 */
export function prefetchTournamentPreview(tournament) {
  if (!tournament || !tournament.id) return;
  const tId = String(tournament.id);

  try {
    sessionStorage.setItem(`t_preview_${tId}`, JSON.stringify(tournament));
    cacheSet(`get_tournaments_${tId}`, tournament, 10 * 60 * 1000);
  } catch (e) {}

  const dedupeKey = `prefetch_tourney_${tId}`;
  if (prefetchedTimes.get(dedupeKey) && (Date.now() - prefetchedTimes.get(dedupeKey) < 30000)) {
    return;
  }
  prefetchedTimes.set(dedupeKey, Date.now());

  // Background warm-up of matches and registrations
  Promise.all([
    supabase
      .from('tournament_matches')
      .select('*')
      .eq('tournament_id', tId)
      .order('match_number', { ascending: false })
      .limit(30),
    supabase
      .from('registrations')
      .select('*')
      .eq('tournament_id', tId)
      .limit(200)
  ]).then(([matchesRes, regsRes]) => {
    if (matchesRes?.data && matchesRes.data.length > 0) {
      cacheSet(`filter_tournament_matches_tournament_id:${tId}_-match_number_50`, matchesRes.data, 5 * 60 * 1000);
      cacheSet(`filter_tournament_matches_tournament_id:${tId}_null_50`, matchesRes.data, 5 * 60 * 1000);
    }
    if (regsRes?.data && regsRes.data.length > 0) {
      cacheSet(`filter_registrations_tournament_id:${tId}_null_10000`, regsRes.data, 5 * 60 * 1000);
    }
  }).catch(() => {});
}

export const prefetchTournamentFull = prefetchTournamentPreview;

/**
 * Pre-cache chat messages on friend or group item hover/pointer-down
 * Allows 0ms chat interface opening with no spinner!
 */
export function prefetchChatMessages(chatId) {
  if (!chatId) return;
  const cId = String(chatId);
  const dedupeKey = `prefetch_chat_${cId}`;
  if (prefetchedTimes.get(dedupeKey) && (Date.now() - prefetchedTimes.get(dedupeKey) < 20000)) {
    return;
  }
  prefetchedTimes.set(dedupeKey, Date.now());

  // 1. Fast check if localStorage already has messages
  try {
    const cached = localStorage.getItem(`chat_cache_${cId}`);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) return;
    }
  } catch (e) {}

  // 2. Fast check localChatDB (IndexedDB) and pre-warm into localStorage
  localChatDB.getMessages(cId, 30).then(localMsgs => {
    if (Array.isArray(localMsgs) && localMsgs.length > 0) {
      try {
        sessionStorage.setItem(`chat_cache_${cId}`, JSON.stringify(localMsgs));
        prefetchBus.set(`chat_${cId}`, localMsgs);
      } catch (e) {}
      return;
    }

    // 3. If local DB doesn't have it, fetch from Supabase
    supabase
      .from('group_chat_messages')
      .select('*')
      .eq('group_id', cId)
      .order('created_at', { ascending: false })
      .limit(35)
      .then(({ data }) => {
        if (data && data.length > 0) {
          const reversed = data.reverse();
          try {
            sessionStorage.setItem(`chat_cache_${cId}`, JSON.stringify(reversed));
            prefetchBus.set(`chat_${cId}`, reversed);
            localChatDB.saveMessages(reversed).catch(() => {});
          } catch (e) {}
        }
      })
      .catch(() => {});
  }).catch(() => {});
}

/**
 * Boot-time route + data kickoff: starts importing the active tab chunk AND fetching
 * its Supabase payload immediately on page reload before AuthContext finishes hydrating.
 */
let _bootPrefetchedPath = null;
export function prefetchActiveRouteOnBoot() {
  if (typeof window === 'undefined') return;
  const rawPath = (window.location.pathname || '/').toLowerCase();
  if (_bootPrefetchedPath === rawPath) return;
  _bootPrefetchedPath = rawPath;

  try {
    if (rawPath.includes('community')) {
      import('@/pages/Community').catch(() => {});
      if (!window.__BH_BOOT_COMMUNITY_PROMISE__) {
        window.__BH_BOOT_COMMUNITY_PROMISE__ = supabase
          .from('community_posts')
          .select('*')
          .order('created_date', { ascending: false })
          .limit(50)
          .then((res) => res)
          .catch(() => ({ data: null, error: true }));
      }
    } else if (rawPath.includes('tournament')) {
      import('@/pages/Tournaments').catch(() => {});
      if (!window.__BH_BOOT_TOURNAMENTS_PROMISE__) {
        window.__BH_BOOT_TOURNAMENTS_PROMISE__ = supabase
          .from('tournaments')
          .select('*')
          .order('created_date', { ascending: false })
          .limit(150)
          .then((res) => res)
          .catch(() => ({ data: null, error: true }));
      }
    } else if (rawPath === '/' || rawPath === '/home') {
      import('@/pages/Home').catch(() => {});
    } else if (rawPath.includes('profile')) {
      import('@/pages/Profile').catch(() => {});
    } else if (rawPath.includes('mediafeed')) {
      import('@/pages/MediaFeed').catch(() => {});
      prefetchTabData('Explore');
    }
  } catch {}
}

/**
 * Intelligent idle scheduler: Pre-warms core tab data during CPU idle time
 */
export function scheduleIdlePrefetch() {
  if (typeof window === 'undefined') return;
  try {
    localChatDB.prewarmRecentChatsLocalStorage(25);
  } catch {}
  const runner = () => {
    prefetchTabData("Play");
    setTimeout(() => prefetchTabData("Explore"), 800);
    setTimeout(() => prefetchTabData("Hub"), 1600);
  };

  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(runner, { timeout: 3000 });
  } else {
    setTimeout(runner, 1200);
  }
}
