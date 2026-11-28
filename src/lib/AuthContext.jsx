import { useNavigate } from 'react-router-dom';
import React, { createContext, useState, useContext, useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { auth } from '@/api/firebaseClient';
import { db } from '@/lib/supabaseAdapter';
import { supabase } from '@/lib/supabaseClient';
import { registerAccountViaApi } from '@/utils/authServices';
import { onAuthStateChanged, signOut, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { doc, getDoc, setDoc, collection, query, where, getDocs, updateDoc, deleteDoc, increment } from '@/lib/supabaseAdapter';
import { getAllUserIds, getDisplayUid } from '@/lib/utils';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const navigate = useNavigate();
  const [user, setUser] = useState(() => {
    try {
      const cached = localStorage.getItem('bh_cached_auth_user') || localStorage.getItem('bh_cached_profile_v2');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.id) return parsed;
      }
    } catch {}
    return null;
  });
  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    try {
      const cached = localStorage.getItem('bh_cached_auth_user') || localStorage.getItem('bh_cached_profile_v2');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.id) return true;
      }
    } catch {}
    return false;
  });
  const [isLoadingAuth, setIsLoadingAuth] = useState(() => {
    try {
      const cached = localStorage.getItem('bh_cached_auth_user') || localStorage.getItem('bh_cached_profile_v2');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.id) return false;
      }
    } catch {}
    return true;
  });
  const [isLoadingPublicSettings, setIsLoadingPublicSettings] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [appPublicSettings, setAppPublicSettings] = useState({});
  const [isSessionTerminated, setIsSessionTerminated] = useState(false);
  const [terminatedDeviceType, setTerminatedDeviceType] = useState('mobile'); // 'mobile' | 'browser'
  const isAuthFlowInProgressRef = useRef(false);

  const pickPreferredPublicUser = (rows) => {
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const isUuid = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
    return rows.find((u) => isUuid(u?.auth_id)) || rows[0];
  };

  // Device & Platform Helper for WhatsApp-standard Hybrid Session Enforcement
  const getDevicePlatform = () => {
    if (typeof window === 'undefined') return 'web';
    const isNative = Boolean(Capacitor?.isNativePlatform?.());
    const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
    return (isNative || isMobileUA) ? 'mobile' : 'web';
  };

  const getOrCreateSessionId = (platform) => {
    if (typeof window === 'undefined') return '';
    let sessId = localStorage.getItem('bh_session_id');
    if (!sessId || !sessId.startsWith(`sess_${platform}_`)) {
      sessId = `sess_${platform}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      localStorage.setItem('bh_session_id', sessId);
      localStorage.setItem('bh_session_platform', platform);
      localStorage.setItem('bh_session_created_at', Date.now().toString());
    }
    return sessId;
  };

  // Helper to load, normalize, and hydrate full profile from Database
  const loadProfileFromDb = async (authId, email, userMetadata = {}, emailVerified = false) => {
    try {
      const cleanEmail = (email || '').toLowerCase().trim();
      const isAdminEmail = cleanEmail === 'shopecdiv@gmail.com' || cleanEmail === 'helpbattlehub@gmail.com';
      const resolvedName = (userMetadata?.full_name || userMetadata?.name || userMetadata?.ign || cleanEmail.split('@')[0] || '').trim();
      let profileData = {
        id: authId,
        auth_id: authId,
        email: cleanEmail,
        emailVerified: Boolean(emailVerified),
        full_name: resolvedName,
        ign: (userMetadata?.ign || resolvedName || '').trim() || 'Player',
        avatar_url: (userMetadata?.avatar_url || '').includes('disnbfcxycwanprgcjer') ? '' : (userMetadata?.avatar_url || ''),
        role: isAdminEmail ? 'admin' : 'user',
        created_date: new Date().toISOString()
      };

      // 1. Check Supabase public.users by id, auth_id, or email
      let matchedDoc = null;
      try {
        const lookupConditions = [`id.eq.${authId}`, `auth_id.eq.${authId}`];
        if (cleanEmail) lookupConditions.push(`email.ilike.${cleanEmail}`);
        const { data: supaUsers } = await supabase
          .from('users')
          .select('*')
          .or(lookupConditions.join(','));

        if (supaUsers && supaUsers.length > 0) {
          if (supaUsers.length > 1) {
            // Intelligently merge duplicate / migrated records
            const bestDoc = { ...supaUsers[0] };
            for (let i = 1; i < supaUsers.length; i++) {
              const u = supaUsers[i];
              if (!bestDoc.avatar_url && u.avatar_url) bestDoc.avatar_url = u.avatar_url;
              if (!bestDoc.bio && u.bio) bestDoc.bio = u.bio;
              if (!bestDoc.game_uid && u.game_uid) bestDoc.game_uid = u.game_uid;
              if ((!bestDoc.ign || bestDoc.ign.trim() === 'Player') && u.ign && u.ign.trim() !== 'Player') bestDoc.ign = u.ign;
              if (u.role === 'admin') bestDoc.role = 'admin';
            }
            matchedDoc = bestDoc;
          } else {
            matchedDoc = supaUsers[0];
          }
        }
      } catch (err) {
        console.warn('[AuthContext] Supabase users lookup error:', err);
      }

      // 2. Fallback to Firestore users collection
      if (!matchedDoc && authId) {
        try {
          const userDocRef = doc(db, 'users', authId);
          const docSnap = await getDoc(userDocRef);
          if (docSnap.exists()) {
            matchedDoc = { id: docSnap.id, ...docSnap.data() };
          }
        } catch (e) {}
      }

      if (matchedDoc) {
        // Auto-heal IGN & Full Name: If IGN is missing or 'Player', align with full_name or entered name
        const dbFullName = (matchedDoc.full_name || userMetadata?.full_name || resolvedName || '').trim();
        let dbIgn = (matchedDoc.ign || '').trim();
        if (!dbIgn || dbIgn === 'Player' || dbIgn === 'Unknown Player') {
          dbIgn = dbFullName || resolvedName || 'Player';
          if (dbIgn && dbIgn !== 'Player' && matchedDoc.id) {
            supabase.from('users').update({ ign: dbIgn }).eq('id', matchedDoc.id).then(() => {}, () => {});
          }
        }
        if (!matchedDoc.full_name && dbIgn && dbIgn !== 'Player' && matchedDoc.id) {
          supabase.from('users').update({ full_name: dbIgn }).eq('id', matchedDoc.id).then(() => {}, () => {});
        }

        profileData = {
          ...profileData,
          ...matchedDoc,
          id: matchedDoc.id || authId,
          auth_id: authId,
          email: matchedDoc.email || cleanEmail,
          emailVerified: true,
          full_name: dbFullName || dbIgn,
          ign: dbIgn || dbFullName,
          avatar_url: (matchedDoc.avatar_url && !matchedDoc.avatar_url.includes('disnbfcxycwanprgcjer')) ? matchedDoc.avatar_url : '',
          banner_url: matchedDoc.banner_url || userMetadata?.banner_url || (typeof localStorage !== 'undefined' ? localStorage.getItem(`bh_banner_${matchedDoc.id || authId}`) : '') || '',
          game: matchedDoc.game || userMetadata?.game || 'FF',
          game_id: matchedDoc.game_uid || matchedDoc.ff_uid || matchedDoc.game_id || userMetadata?.game_id || '',
          social_link_1: matchedDoc.social_link_1 || userMetadata?.social_link_1 || '',
          social_link_2: matchedDoc.social_link_2 || userMetadata?.social_link_2 || ''
        };

        // Attach all resolved IDs for rock-solid cross-referencing
        profileData.linked_ids = getAllUserIds(profileData);

        // Link auth_id in public.users if missing
        if (!matchedDoc.auth_id || matchedDoc.auth_id !== authId) {
          supabase
            .from('users')
            .update({ auth_id: authId })
            .eq('id', profileData.id)
            .then(() => {}, () => {});
        }

        // Admin elevation safeguard & Avatar recovery
        if (cleanEmail === 'shopecdiv@gmail.com' || cleanEmail === 'helpbattlehub@gmail.com') {
          if (profileData.role !== 'admin') {
            profileData.role = 'admin';
            supabase.from('users').update({ role: 'admin' }).eq('id', profileData.id).then(() => {}, () => {});
          }
        }
        if (profileData.email === 'shopecdiv@gmail.com') {
          const defaultAvatar = 'https://ldyipboiekatotlhmyxh.supabase.co/storage/v1/object/public/media/avatars/shopecdiv.png';
          if (!profileData.avatar_url || profileData.avatar_url.includes('disnbfcxycwanprgcjer')) {
            profileData.avatar_url = defaultAvatar;
            supabase.from('users').update({ avatar_url: defaultAvatar }).eq('id', profileData.id).then(() => {}, () => {});
          }
          if (!profileData.auth_id || profileData.auth_id === profileData.id) {
            profileData.auth_id = 'UU2CSKxa59ScOl9A2aSm5GsDMEX2';
          }
          if (!profileData.banner_url) {
            profileData.banner_url = 'https://d3chx8gzg76fvd.cloudfront.net/uploads/1793896802419_1in83n_download.webp';
            supabase.from('users').update({ banner_url: profileData.banner_url }).eq('id', profileData.id).then(() => {}, () => {});
          }
        }
      } else {
        // Create initial profile in public.users with both full_name and ign populated
        try {
          if (!profileData.unique_id) {
            profileData.unique_id = getDisplayUid(profileData);
          }
          profileData.ign = profileData.ign || profileData.full_name || cleanEmail.split('@')[0];
          profileData.full_name = profileData.full_name || profileData.ign || cleanEmail.split('@')[0];
          profileData.avatar_url = profileData.avatar_url || '';

          const { data: existingByEmail } = await supabase
            .from('users')
            .select('id')
            .ilike('email', cleanEmail)
            .limit(1);

          if (!existingByEmail || existingByEmail.length === 0) {
            const { emailVerified: _ev, email_verified: _ev2, ...dbProfile } = profileData;
            const { error: upsertErr } = await supabase
              .from('users')
              .upsert([dbProfile], { onConflict: 'id' });
            if (upsertErr) {
              console.warn('[AuthContext] Initial profile upsert error:', upsertErr.message);
            }
          }

          await supabase.from('wallets').upsert([{
            id: profileData.id,
            user_id: profileData.id,
            bh_coin_balance: 0,
            diamond_balance: 0,
            created_date: new Date().toISOString()
          }], { onConflict: 'id' });
        } catch (e) {
          console.warn('[AuthContext] Initial profile creation warning:', e);
        }
      }

      // Sync FCM Token (match by both id and auth_id for 100% guarantee)
      const localFCM = localStorage.getItem('fcm_token');
      if (localFCM && profileData.fcm_token !== localFCM) {
        profileData.fcm_token = localFCM;
        const lookup = profileData.auth_id && profileData.auth_id !== profileData.id
          ? `id.eq.${profileData.id},auth_id.eq.${profileData.auth_id}`
          : `id.eq.${profileData.id}`;
        supabase.from('users').update({ fcm_token: localFCM }).or(lookup).then(() => {}, () => {});
      }

      // Check if user is banned
      if (profileData.is_banned) {
        await supabase.auth.signOut().catch(() => {});
        setUser(null);
        setIsAuthenticated(false);
        try {
          localStorage.removeItem('bh_cached_auth_user');
          localStorage.removeItem('bh_cached_profile_v2');
        } catch(e) {}
        throw new Error('🚫 Your account has been suspended for fair play violation. Please contact contact@battlehub.site.');
      }

      // Auto-heal wallet entry if missing (guarantees balance queries never fail)
      const targetUserId = profileData.id || profileData.auth_id;
      if (targetUserId) {
        supabase.from('wallets').upsert([{
          id: targetUserId,
          user_id: targetUserId,
          bh_coin_balance: 0,
          diamond_balance: 0,
          created_date: new Date().toISOString()
        }], { onConflict: 'id', ignoreDuplicates: true }).then(() => {}, () => {});
      }

      // Mark Online status & Daily streak
      profileData.activity_status = 'Online';
      const updateData = { activity_status: 'Online', last_active: new Date().toISOString() };

      const today = new Date().toISOString().split('T')[0];
      const lastLoginStr = profileData.last_login_date || '';
      if (lastLoginStr !== today) {
        const yesterdayDate = new Date();
        yesterdayDate.setDate(yesterdayDate.getDate() - 1);
        const yesterday = yesterdayDate.toISOString().split('T')[0];

        let newStreak = (lastLoginStr === yesterday) ? (profileData.login_streak || 0) + 1 : 1;
        let xpToAdd = 20;
        if (newStreak >= 7) {
          xpToAdd += 150;
          newStreak = 0;
        }

        updateData.last_login_date = today;
        updateData.login_streak = newStreak;
        updateData.xp = (profileData.xp || 0) + xpToAdd;

        profileData.xp = updateData.xp;
        profileData.login_streak = newStreak;
        profileData.last_login_date = today;
      }

      // Permanent 9-digit gaming UID with BH prefix (e.g. BH123456789)
      const standardUid = getDisplayUid(profileData);
      profileData.unique_id = standardUid;
      updateData.unique_id = standardUid;

      const syncLookup = profileData.auth_id && profileData.auth_id !== profileData.id
        ? `id.eq.${profileData.id},auth_id.eq.${profileData.auth_id}`
        : `id.eq.${profileData.id}`;
      supabase.from('users').update(updateData).or(syncLookup).then(() => {}, () => {});

      if (!isAuthFlowInProgressRef.current) {
        setUser(profileData);
        setIsAuthenticated(true);
      }
      try { localStorage.setItem('bh_cached_auth_user', JSON.stringify(profileData)); } catch(e) {}
      return profileData;
    } catch (err) {
      console.error('[AuthContext] loadProfileFromDb error:', err);
      throw err;
    } finally {
      setIsLoadingAuth(false);
    }
  };

  useEffect(() => {
    // Safety timer: Ensure app never hangs on loading screen for more than 2.5s
    const safetyTimer = setTimeout(() => {
      setIsLoadingAuth(false);
    }, 2500);

    let isMounted = true;

    // 1. Listen to native Supabase Auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!isMounted) return;
      clearTimeout(safetyTimer);
      setAuthError(null);

      if (isAuthFlowInProgressRef.current) {
        return;
      }

      if (session?.user) {
        try {
          await loadProfileFromDb(
            session.user.id,
            session.user.email,
            session.user.user_metadata,
            Boolean(session.user.email_confirmed_at)
          );
        } catch (err) {
          console.error('[AuthContext] Supabase session hydration error:', err);
          setIsLoadingAuth(false);
        }
      } else {
        // Fallback: Check if Firebase Auth session exists from previous login
        if (auth.currentUser) {
          try {
            await loadProfileFromDb(
              auth.currentUser.uid,
              auth.currentUser.email,
              { full_name: auth.currentUser.displayName },
              auth.currentUser.emailVerified
            );
          } catch (e) {
            setUser(null);
            setIsAuthenticated(false);
            setIsLoadingAuth(false);
          }
        } else {
          setUser(null);
          setIsAuthenticated(false);
          setIsLoadingAuth(false);
        }
      }
    });

    // 2. Immediate session restore on mount
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user && isMounted && !isAuthFlowInProgressRef.current) {
        clearTimeout(safetyTimer);
        loadProfileFromDb(
          session.user.id,
          session.user.email,
          session.user.user_metadata,
          Boolean(session.user.email_confirmed_at)
        );
      }
    }).catch(() => {});

    return () => {
      isMounted = false;
      clearTimeout(safetyTimer);
      subscription?.unsubscribe();
    };
  }, []);

  // Listen for late FCM token injections
  useEffect(() => {
    const handleToken = async (e) => {
      const token = e.detail;
      if (user && user.id && user.fcm_token !== token) {
        try {
          const lookup = user.auth_id && user.auth_id !== user.id
            ? `id.eq.${user.id},auth_id.eq.${user.auth_id}`
            : `id.eq.${user.id}`;
          await supabase.from('users').update({ fcm_token: token }).or(lookup);
          await supabase.from('users').update({ fcm_token: null }).eq('fcm_token', token).neq('id', user.id);
          setUser(prev => ({ ...prev, fcm_token: token }));
        } catch (err) {
          console.error('Failed to sync late FCM token:', err);
        }
      }
    };
    const handleNativeFcm = (e) => {
      const token = e?.detail || e;
      if (token && typeof token === 'string') handleToken(token);
    };
    window.addEventListener('fcmTokenReceived', handleToken);
    window.addEventListener('nativeFcmToken', handleNativeFcm);
    return () => {
      window.removeEventListener('fcmTokenReceived', handleToken);
      window.removeEventListener('nativeFcmToken', handleNativeFcm);
    };
  }, [user]);

  // Online/Offline presence logic
  useEffect(() => {
    if (!user || !user.id) return;

    let lastUpdate = 0;
    const setStatus = async (status, force = false) => {
      const now = Date.now();
      if (!force && status === 'Online' && now - lastUpdate < 25000) return;
      lastUpdate = now;
      try {
        await supabase.from('users').update({
          activity_status: status,
          last_active: new Date().toISOString()
        }).eq('id', user.id);
      } catch (err) {}
    };

    setStatus('Online', true);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        setStatus('Offline', true);
      } else {
        setStatus('Online', true);
      }
    };

    const handleBeforeUnload = () => {
      setStatus('Offline', true);
    };

    window.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handleBeforeUnload);
    window.addEventListener('beforeunload', handleBeforeUnload);

    const heartbeatInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        setStatus('Online', true);
      }
    }, 3 * 60 * 1000);

    return () => {
      window.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handleBeforeUnload);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      clearInterval(heartbeatInterval);
    };
  }, [user?.id]);

  // WhatsApp Standard: Sync user session & FCM token to Native Android SharedPreferences & Supabase
  // Enables 100% accurate background call reception, screen wakeup, and sender identity
  useEffect(() => {
    if (!user?.id || typeof window === 'undefined') return;

    if (Capacitor.isNativePlatform()) {
      import('@/lib/CallContext').then(({ getNativeCall }) => {
        const nativeCall = getNativeCall?.();
        if (nativeCall) {
          if (typeof nativeCall.syncUserSession === 'function') {
            nativeCall.syncUserSession({
              userId: user.id || '',
              userIgn: user.ign || user.full_name || 'Player',
              userName: user.full_name || user.username || user.ign || 'Player',
              avatarUrl: user.avatar_url || '',
              email: user.email || ''
            }).catch(() => {});
          }

          if (typeof nativeCall.getFcmToken === 'function') {
            nativeCall.getFcmToken().then(async ({ token }) => {
              if (token) {
                const localActiveToken = localStorage.getItem('bh_mobile_active_token');
                
                // WhatsApp Standard: When a mobile device registers its token
                if (localActiveToken !== token) {
                  try {
                    // Check if another phone was previously active for this user
                    const { data: dbUser } = await supabase
                      .from('users')
                      .select('fcm_token')
                      .eq('id', user.id)
                      .maybeSingle();

                    const oldToken = dbUser?.fcm_token;
                    if (oldToken && oldToken !== token) {
                      console.log('[AuthContext] 🚨 New mobile phone detected! Revoking old phone session:', oldToken.slice(0, 15));
                      
                      // 1. Send silent high-priority force logout push to old phone
                      import('@/lib/pushNotificationService').then(({ sendForceLogoutPush }) => {
                        sendForceLogoutPush({ recipientToken: oldToken, userId: user.id }).catch(() => {});
                      });

                      // 2. Broadcast real-time session revocation via Supabase Realtime Channel
                      const sessionCh = supabase.channel(`user_session_${user.id}`);
                      sessionCh.subscribe((st) => {
                        if (st === 'SUBSCRIBED') {
                          sessionCh.send({
                            type: 'broadcast',
                            event: 'force_logout',
                            payload: { activeToken: token, userId: user.id }
                          });
                        }
                      });

                      // 3. Security Email: Alert user that a new mobile device logged into their account
                      try {
                        import('@/utils/awsEmail').then(({ sendNewLoginAlertEmail }) => {
                          import('@/utils/deviceHelper').then(({ getDeviceInfo }) => {
                            sendNewLoginAlertEmail({
                              to_email: user.email,
                              user_name: user.ign || user.full_name || 'Player',
                              device: getDeviceInfo(),
                              unique_id: user.unique_id || 'BH-MEMBER',
                              time: new Date().toISOString()
                            }).catch(() => {});
                          });
                        });
                      } catch (mailErr) {}
                    }
                  } catch (e) {
                    console.warn('[AuthContext] Error revoking old device session:', e);
                  }

                  localStorage.setItem('fcm_token', token);
                  localStorage.setItem('bh_mobile_active_token', token);
                  const lookup = user.auth_id && user.auth_id !== user.id
                    ? `id.eq.${user.id},auth_id.eq.${user.auth_id}`
                    : `id.eq.${user.id}`;
                  await supabase.from('users').update({ fcm_token: token }).or(lookup);
                  await supabase.from('users').update({ fcm_token: null }).eq('fcm_token', token).neq('id', user.id);
                  console.log('[AuthContext] ✅ Synced active mobile FCM token to Supabase for:', user.id);
                }
              }
            }).catch(() => {});
          }
        }
      }).catch(() => {});
    }

    // Direct localStorage fallback sync to Supabase (Only for Native Mobile App)
    if (Capacitor.isNativePlatform()) {
      try {
        const cachedToken = localStorage.getItem('fcm_token');
        if (cachedToken) {
          const lookup = user.auth_id && user.auth_id !== user.id
            ? `id.eq.${user.id},auth_id.eq.${user.auth_id}`
            : `id.eq.${user.id}`;
          supabase.from('users').update({ fcm_token: cachedToken }).or(lookup).then(() => {
            console.log('[AuthContext] ✅ Synced cached FCM token to Supabase for:', user.id);
          }).catch(() => {});
        }
      } catch (e) {}
    }
  }, [user?.id, user?.ign, user?.avatar_url]);


  // ─── WhatsApp Standard: Strict Hybrid Device Enforcement ───────────────────────
  // Rule: 1 Mobile Phone + 1 PC/Browser allowed concurrently.
  // 2 Mobiles -> Older Mobile gets terminated instantly.
  // 2 PCs     -> Older PC gets terminated instantly.
  useEffect(() => {
    if (!user?.id) return;

    const currentPlatform = getDevicePlatform();
    let mySessionId = localStorage.getItem('bh_session_id');
    if (!mySessionId) {
      mySessionId = getOrCreateSessionId(currentPlatform);
      const sessionField = currentPlatform === 'mobile' ? 'active_mobile_session' : 'active_web_session';
      if (!user[sessionField]) {
        const syncLookup = user.auth_id && user.auth_id !== user.id
          ? `id.eq.${user.id},auth_id.eq.${user.auth_id}`
          : `id.eq.${user.id}`;
        supabase.from('users').update({ [sessionField]: mySessionId }).or(syncLookup).then(() => {}, () => {});
      }
    }

    const handleSessionTerminated = (targetType = 'mobile') => {
      if (isSessionTerminated) return;
      console.warn(`[AuthContext] 🚨 Strict Hybrid Device Enforcement: Logged in on another ${targetType}!`);
      setTerminatedDeviceType(targetType);
      setIsSessionTerminated(true);
      try {
        localStorage.removeItem('bh_cached_auth_user');
        localStorage.removeItem('bh_cached_profile_v2');
        localStorage.removeItem('bh_session_id');
        localStorage.removeItem('bh_session_platform');
        localStorage.removeItem('bh_session_created_at');
        import('@/lib/CallContext').then(({ getNativeCall }) => {
          getNativeCall?.()?.cancelAllNotifications?.();
        });
      } catch {}
    };

    // 1. Supabase Realtime Broadcast Channel (0ms instant kill switch)
    const sessionChannel = supabase.channel(`user_session_${user.id}`)
      .on('broadcast', { event: 'force_logout' }, (event) => {
        const payload = event?.payload;
        if (!payload) return;
        // Only terminate if the new login happened on the SAME platform category!
        // Mobile kicks Mobile; Web kicks Web; Mobile NEVER kicks Web!
        if (payload.platform === currentPlatform) {
          const activeSess = localStorage.getItem('bh_session_id');
          if (activeSess && payload.newSessionId && payload.newSessionId !== activeSess) {
            handleSessionTerminated(currentPlatform === 'mobile' ? 'mobile' : 'browser');
          }
        }
      })
      .subscribe();

    // 2. Supabase Postgres DB Changes on users table
    const dbSub = supabase
      .channel(`user_db_session_${user.id}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'users',
        filter: `id=eq.${user.id}`
      }, (payload) => {
        const newRecord = payload.new;
        if (!newRecord) return;
        const activeSess = localStorage.getItem('bh_session_id');
        if (!activeSess) return;

        // Grace period right after login to avoid race conditions
        const sessCreated = Number(localStorage.getItem('bh_session_created_at')) || 0;
        if (Date.now() - sessCreated < 15000) return;

        if (currentPlatform === 'mobile') {
          const s = newRecord.active_mobile_session;
          if (s && typeof s === 'string' && s.startsWith('sess_mobile_') && s !== activeSess) {
            handleSessionTerminated('mobile');
          }
        } else {
          const s = newRecord.active_web_session;
          if (s && typeof s === 'string' && s.startsWith('sess_web_') && s !== activeSess) {
            handleSessionTerminated('browser');
          }
        }
      })
      .subscribe();

    // 3. Native event from IncomingCallService background push
    const nativeLogoutHandler = () => handleSessionTerminated('mobile');
    window.addEventListener('nativeForceLogout', nativeLogoutHandler);

    // 4. On App Resume / Visibility check (catches offline/flight mode reconnect)
    const checkValidity = async () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const activeSess = localStorage.getItem('bh_session_id');
      if (!activeSess || !user?.id) return;

      // Grace period: session established recently on this device, skip to avoid race conditions
      const sessCreated = Number(localStorage.getItem('bh_session_created_at')) || 0;
      if (Date.now() - sessCreated < 20000) return;

      try {
        const field = currentPlatform === 'mobile' ? 'active_mobile_session' : 'active_web_session';
        const syncLookup = user.auth_id && user.auth_id !== user.id
          ? `id.eq.${user.id},auth_id.eq.${user.auth_id}`
          : `id.eq.${user.id}`;
        const { data: sessRows } = await supabase.from('users').select(field).or(syncLookup).limit(1);
        const serverSession = sessRows?.[0]?.[field];
        if (serverSession && typeof serverSession === 'string' && serverSession.startsWith(`sess_${currentPlatform}_`) && serverSession !== activeSess) {
          handleSessionTerminated(currentPlatform === 'mobile' ? 'mobile' : 'browser');
        }
      } catch {}
    };

    // Delayed check on mount to let initial login updates settle cleanly
    const mountCheckTimer = setTimeout(() => {
      checkValidity();
    }, 3000);

    window.addEventListener('visibilitychange', checkValidity);

    return () => {
      clearTimeout(mountCheckTimer);
      sessionChannel.unsubscribe();
      dbSub.unsubscribe();
      window.removeEventListener('nativeForceLogout', nativeLogoutHandler);
      window.removeEventListener('visibilitychange', checkValidity);
    };
  }, [user?.id]);

  const logout = async (shouldRedirect = true, isTerminatedLogout = false) => {
    try {
      const activeUser = user || authUser;
      const activeUserId = activeUser?.id;
      const activeAuthId = activeUser?.auth_id;

      // DO NOT erase session in DB if this device was terminated by another device!
      // The session in DB now belongs to the OTHER active device!
      if (activeUserId && !isTerminatedLogout && !isSessionTerminated) {
        const currentPlatform = getDevicePlatform();
        const sessionField = currentPlatform === 'mobile' ? 'active_mobile_session' : 'active_web_session';
        const lookup = activeAuthId
          ? `id.eq.${activeUserId},auth_id.eq.${activeAuthId}`
          : `id.eq.${activeUserId}`;
        const updatePayload = { activity_status: 'Offline', [sessionField]: null, fcm_token: null };
        await supabase
          .from('users')
          .update(updatePayload)
          .or(lookup)
          .then(() => {}, () => {});
      }

      // 2. Clear native notifications & local tokens & wipe native session
      try {
        if (typeof window !== 'undefined') {
          localStorage.removeItem('fcm_token');
          localStorage.removeItem('bh_mobile_active_token');
          localStorage.removeItem('bh_fcm_token');
          localStorage.removeItem('bh_active_call_session');
          localStorage.removeItem('bh_pending_call');
          localStorage.removeItem('bh_pending_nav');
          localStorage.removeItem('bh_cached_auth_user');
          localStorage.removeItem('bh_cached_profile_v2');
          localStorage.removeItem('bh_avatar_me');
          localStorage.removeItem('bh_banner_me');
          localStorage.removeItem('bh_avatar_current');
          localStorage.removeItem('bh_banner_current');
          if (activeUserId) {
            localStorage.removeItem(`bh_avatar_${activeUserId}`);
            localStorage.removeItem(`bh_banner_${activeUserId}`);
          }
          localStorage.removeItem('user_id');
          localStorage.removeItem('bh_session_id');
          localStorage.removeItem('bh_session_platform');
        }
        const { getNativeCall } = await import('@/lib/CallContext');
        const nativeCall = getNativeCall?.();
        if (nativeCall && nativeCall.cancelAllNotifications) {
          await nativeCall.cancelAllNotifications().catch(() => {});
        }
      } catch (e) {}

      await supabase.auth.signOut().catch(() => {});
      await signOut(auth).catch(() => {});
      setUser(null);
      setIsAuthenticated(false);
      if (shouldRedirect) {
        navigate('/auth/login');
      }
    } catch (e) {
      console.error('Logout error:', e);
    }
  };

  /**
   * 🚀 Unified Hybrid Login:
   * 1. Attempts Supabase Auth signInWithPassword.
   * 2. If user not yet in Supabase Auth, validates against Firebase Auth,
   *    seamlessly migrates user to Supabase Auth via /api/migrate-user, and logs in.
   */
  const assignHybridSession = async (profile) => {
    if (!profile?.id) return;
    try {
      const currentPlatform = getDevicePlatform();
      const newSessionId = `sess_${currentPlatform}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      if (typeof window !== 'undefined') {
        localStorage.setItem('bh_session_id', newSessionId);
        localStorage.setItem('bh_session_platform', currentPlatform);
        localStorage.setItem('bh_session_created_at', Date.now().toString());
      }

      const sessionField = currentPlatform === 'mobile' ? 'active_mobile_session' : 'active_web_session';
      const syncLookup = profile.auth_id && profile.auth_id !== profile.id
        ? `id.eq.${profile.id},auth_id.eq.${profile.auth_id}`
        : `id.eq.${profile.id}`;

      await supabase.from('users').update({
        [sessionField]: newSessionId,
        last_active: new Date().toISOString()
      }).or(syncLookup);

      const sessionChan = supabase.channel(`user_session_${profile.id}`);
      sessionChan.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          sessionChan.send({
            type: 'broadcast',
            event: 'force_logout',
            payload: {
              platform: currentPlatform,
              newSessionId,
              timestamp: Date.now()
            }
          }).then(() => {
            setTimeout(() => sessionChan.unsubscribe(), 2500);
          }).catch(() => {});
        }
      });
    } catch (sessErr) {
      console.warn('[AuthContext] Session assignment error:', sessErr);
    }
  };

  const login = async (email, password) => {
    isAuthFlowInProgressRef.current = true;
    try {
      setAuthError(null);
      const cleanEmail = String(email || '').trim().toLowerCase();
      const rawPassword = String(password || '');
      const cleanPassword = rawPassword.trim();

      let supaSessionUser = null;

      // Step 1: Direct Supabase Auth (try trimmed password, then raw if different)
      let { data: supaAuth, error: supaErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password: cleanPassword
      });

      if (supaErr && rawPassword !== cleanPassword) {
        const retryRaw = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: rawPassword
        });
        if (!retryRaw.error && retryRaw.data?.user) {
          supaAuth = retryRaw.data;
          supaErr = null;
        }
      }

      // Auto-heal unconfirmed users if Supabase throws email_not_confirmed
      if (supaErr && (supaErr.message?.includes('Email not confirmed') || supaErr.code === 'email_not_confirmed')) {
        try {
          const { data: existingUsers } = await supabase
            .from('users')
            .select('id, auth_id, email')
            .ilike('email', cleanEmail)
            .limit(10);
          const existingUser = pickPreferredPublicUser(existingUsers);

          const authId = existingUser?.auth_id || existingUser?.id;
          if (authId) {
            await updateSupabaseUserAdmin(authId, { email_confirm: true });
            const retryRes = await supabase.auth.signInWithPassword({
              email: cleanEmail,
              password: cleanPassword
            });
            if (!retryRes.error && retryRes.data?.user) {
              supaAuth = retryRes.data;
              supaErr = null;
            }
          }
        } catch (healErr) {
          console.warn('[Auth] Auto-confirm email heal warning:', healErr);
        }
      }

      if (!supaErr && supaAuth?.user) {
        console.log('[Auth] Logged in directly via Supabase Auth ✅');
        supaSessionUser = supaAuth.user;
      } else {
        console.log('[Auth] Supabase login failed, checking fallback credentials for:', cleanEmail);

        // Fetch user from public.users to inspect IDs
        const { data: existingUsers } = await supabase
          .from('users')
          .select('id, auth_id, email, full_name, ign')
          .ilike('email', cleanEmail)
          .limit(10);
        const existingUser = pickPreferredPublicUser(existingUsers);

        const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        let authId = (existingUser?.auth_id && UUID_REGEX.test(existingUser.auth_id)) ? existingUser.auth_id : null;

        // Step 2: Fallback check against Firebase Auth (verifies ID token server-side via /api/migrate-user):
        let fbCred = null;
        try {
          fbCred = await signInWithEmailAndPassword(auth, cleanEmail, cleanPassword);
          console.log('[Auth] Password verified with Firebase Auth! Syncing to Supabase Auth...');
        } catch (fbErr) {
          if (rawPassword !== cleanPassword) {
            try {
              fbCred = await signInWithEmailAndPassword(auth, cleanEmail, rawPassword);
            } catch (e2) {}
          }
        }

        if (fbCred?.user) {
          const passToSync = cleanPassword;
          try {
            const firebaseIdToken = await fbCred.user.getIdToken();
            const migEndpoints = ['/api/migrate-user', '/api/local/migrate-user', 'https://www.battlehubff.site/api/migrate-user'];
            for (const ep of migEndpoints) {
              try {
                const migRes = await fetch(ep, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    email: cleanEmail,
                    password: passToSync,
                    fullName: existingUser?.full_name || existingUser?.ign || cleanEmail.split('@')[0],
                    firebaseIdToken,
                  }),
                });
                if (migRes.ok) break;
              } catch (_) {}
            }
          } catch (_) {}

          // Retry Supabase sign-in now that credentials are synchronized
          const { data: retrySupa, error: retryErr } = await supabase.auth.signInWithPassword({
            email: cleanEmail,
            password: passToSync
          });

          if (retrySupa?.user) {
            supaSessionUser = retrySupa.user;
            console.log('[Auth] JIT Migration to Supabase Auth succeeded! ✅');
          }
        }

        if (!supaSessionUser) {
          throw new Error('❌ Wrong Email or Password. Please check again.');
        }
      }
      // Step 3: Hydrate Profile and commit state BEFORE resolving!
      if (supaSessionUser) {
        const profile = await loadProfileFromDb(
          supaSessionUser.id,
          supaSessionUser.email,
          supaSessionUser.user_metadata,
          true
        );

        // Assign session token in localStorage & DB BEFORE committing authenticated state
        await assignHybridSession(profile);
        setUser(profile);
        setIsAuthenticated(true);

        // Security: Detect new device or browser login & send Security Alert
        try {
          const { getDeviceInfo, getDeviceFingerprint } = await import('@/utils/deviceHelper');
          const currentDeviceId = getDeviceFingerprint();
          const metaKnown = supaSessionUser?.user_metadata?.known_devices;
          const knownDevices = Array.isArray(metaKnown) ? metaKnown : (Array.isArray(profile?.known_devices) ? profile.known_devices : []);
          const isLocallyRecognized = typeof window !== 'undefined' && localStorage.getItem('bh_recognized_device_' + supaSessionUser.id);

          if (!knownDevices.includes(currentDeviceId) && !isLocallyRecognized) {
            const updatedDevices = [...knownDevices, currentDeviceId];
            profile.known_devices = updatedDevices;

            // Save new known device to Supabase Auth metadata & localStorage
            try {
              if (typeof window !== 'undefined') {
                localStorage.setItem('bh_recognized_device_' + supaSessionUser.id, 'true');
              }
              supabase.auth.updateUser({ data: { ...(supaSessionUser.user_metadata || {}), known_devices: updatedDevices } }).catch(() => {});
            } catch (e) {}

            // Dispatch Security Alert: New Sign-in Detected
            const { sendNewLoginAlertEmail } = await import('@/utils/awsEmail');
            sendNewLoginAlertEmail({
              to_email: profile.email || cleanEmail,
              user_name: profile.ign || profile.full_name || 'Player',
              device: getDeviceInfo(),
              unique_id: profile.unique_id || getDisplayUid(profile),
              time: new Date().toISOString()
            }).catch(err => console.warn('[AuthContext] New login alert notice:', err?.message));
          }
        } catch (secErr) {
          console.warn('[AuthContext] Device check error:', secErr);
        }

        return true;
      }

      return false;
    } catch (e) {
      console.error('Login error:', e);
      throw e;
    } finally {
      isAuthFlowInProgressRef.current = false;
    }
  };

  /**
   * 🚀 Direct Supabase Auth Registration
   */
  const register = async (email, password, fullName) => {
    isAuthFlowInProgressRef.current = true;
    try {
      if (typeof window !== 'undefined') {
        [
          'bh_cached_auth_user',
          'bh_cached_profile_v2',
          'bh_avatar_me',
          'bh_banner_me',
          'bh_avatar_current',
          'bh_banner_current',
          'bh_session_id',
          'bh_session_platform',
          'bh_session_created_at'
        ].forEach((k) => {
          try { localStorage.removeItem(k); } catch (e) {}
        });
      }
      setAuthError(null);
      const cleanEmail = String(email).trim().toLowerCase();
      const cleanName = (fullName || cleanEmail.split('@')[0] || '').trim();

      // 1. Create user with pre-confirmed email via Native Supabase Admin
      let supaUser = null;
      try {
        const { data: adminCreated, error: adminErr } = await registerAccountViaApi({
          email: cleanEmail,
          password: password,
          fullName: cleanName,
        });

        if (adminCreated?.id || adminCreated?.user?.id) {
          supaUser = adminCreated.user || adminCreated;
        } else if (adminErr) {
          const msg = String(adminErr.message || '').toLowerCase();
          if (msg.includes('already') || msg.includes('exists') || msg.includes('registered') || adminErr.status === 422) {
            throw new Error('This email is already registered. Please login instead.');
          }
        }
      } catch (err) {
        if (err.message?.includes('already')) throw err;
      }

      // Fallback: standard signUp + immediate auto-confirm
      if (!supaUser) {
        const { data: supaReg, error: regErr } = await supabase.auth.signUp({
          email: cleanEmail,
          password: password,
          options: {
            data: {
              full_name: cleanName,
              ign: cleanName
            }
          }
        });

        if (regErr) {
          if (regErr.message?.includes('already')) {
            throw new Error('This email is already registered. Please login instead.');
          }
          throw regErr;
        }

        supaUser = supaReg?.user;

      }

      if (!supaUser) throw new Error('Registration failed to create user.');

      const generatedUid = getDisplayUid(supaUser.id);

      const profileData = {
        id: supaUser.id,
        auth_id: supaUser.id,
        email: cleanEmail,
        unique_id: generatedUid,
        ign: cleanName,
        full_name: cleanName,
        avatar_url: '',
        role: (cleanEmail === 'shopecdiv@gmail.com' || cleanEmail === 'helpbattlehub@gmail.com') ? 'admin' : 'user',
        created_date: new Date().toISOString()
      };

      const { error: regUpsertErr } = await supabase.from('users').upsert([profileData], { onConflict: 'id' });
      if (regUpsertErr) {
        console.warn('[AuthContext] Register profile upsert warning:', regUpsertErr.message);
      }
      await supabase.from('wallets').upsert([{
        id: supaUser.id,
        user_id: supaUser.id,
        bh_coin_balance: 0,
        diamond_balance: 0,
        created_date: new Date().toISOString()
      }], { onConflict: 'id' });

      // Automatically sign in the user so no manual re-login is needed
      let { data: signData, error: signErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password: password
      });

      if (signErr && (signErr.message?.includes('Email not confirmed') || signErr.code === 'email_not_confirmed')) {
        try {
          const retrySign = await supabase.auth.signInWithPassword({
            email: cleanEmail,
            password: password
          });
          signData = retrySign.data;
          signErr = retrySign.error;
        } catch (confirmErr) {
          console.warn('[AuthContext] Auto-confirm during register failed:', confirmErr?.message);
        }
      }

      let activeAuthUser = signData?.session ? (signData?.user || null) : null;
      if (!activeAuthUser) {
        const { data: sessCheck } = await supabase.auth.getSession();
        if (sessCheck?.session?.user && sessCheck.session.user.email?.toLowerCase() === cleanEmail) {
          activeAuthUser = sessCheck.session.user;
        }
      }

      if (!activeAuthUser) {
        throw new Error(signErr?.message || 'Account created, but auto-login failed. Please login once.');
      }

      const profile = await loadProfileFromDb(
        activeAuthUser.id,
        activeAuthUser.email || cleanEmail,
        activeAuthUser.user_metadata,
        true
      );
      if (profile) {
        profile.emailVerified = true;
        await assignHybridSession(profile);
        try { localStorage.setItem('bh_cached_auth_user', JSON.stringify(profile)); } catch (e) {}
        setUser(profile);
        setIsAuthenticated(true);
      }

      // Send Clean Official Welcome Email via AWS SES in background
      try {
        const { sendWelcomeEmail } = await import('@/utils/awsEmail');
        sendWelcomeEmail({
          to_email: cleanEmail,
          user_name: fullName || cleanEmail.split('@')[0],
          unique_id: generatedUid,
          created_at: new Date().toISOString()
        }).catch(err => console.warn('[AuthContext] Welcome email notice:', err?.message));
      } catch (e) {}

      return true;
    } catch (e) {
      console.error('Registration error:', e);
      throw e;
    } finally {
      isAuthFlowInProgressRef.current = false;
    }
  };

  const navigateToLogin = () => {
    navigate('/auth/login');
  };

  const reloadUser = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) {
      await loadProfileFromDb(
        session.user.id,
        session.user.email,
        session.user.user_metadata,
        Boolean(session.user.email_confirmed_at)
      );
    }
  };

  const checkAppState = async () => {
    return true;
  };

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated,
      isLoadingAuth,
      isLoadingPublicSettings,
      authError,
      appPublicSettings,
      logout,
      navigateToLogin,
      checkAppState,
      login,
      register,
      setUser,
      reloadUser
    }}>
      {children}
      {isSessionTerminated && (
        <div className="fixed inset-0 z-[999999] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-300">
          <div className="w-full max-w-sm bg-gradient-to-b from-[#181d26] to-[#0f1217] border border-orange-500/40 rounded-3xl p-6 text-center shadow-2xl shadow-orange-500/20">
            <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-orange-500/10 border border-orange-500/30 flex items-center justify-center text-3xl">
              {terminatedDeviceType === 'browser' ? '💻' : '📱'}
            </div>
            <h3 className="text-xl font-bold text-white mb-2">
              {terminatedDeviceType === 'browser' ? 'Logged Out on This Browser' : 'Logged Out on This Device'}
            </h3>
            <p className="text-sm text-slate-300 mb-6 leading-relaxed">
              {terminatedDeviceType === 'browser'
                ? 'Your BattleHub account was just logged in on another PC or browser window. As per security rules, you can only have one active browser session at a time.'
                : 'Your BattleHub account was just logged in on another mobile phone. As per security rules, your account can only be active on one mobile phone at a time.'}
            </p>
            <button
              onClick={() => {
                setIsSessionTerminated(false);
                logout(true, true);
              }}
              className="w-full py-3.5 px-4 bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-600 hover:to-amber-700 text-white font-semibold rounded-xl shadow-lg shadow-orange-500/30 transition-all active:scale-[0.98]"
            >
              Log In Again
            </button>
          </div>
        </div>
      )}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
