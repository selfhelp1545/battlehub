import React, { useState, useEffect, useRef, useCallback } from "react";
import { User } from "@/entities/User";
import { PartyInvite, Party } from "@/api/entities";
import { X, Check, Users, ShieldOff } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import { db } from '@/lib/supabaseAdapter';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/lib/AuthContext';
import { getAllUserIds } from '@/lib/utils';
import { collection, query, where, onSnapshot, getDoc, doc, setDoc } from '@/lib/supabaseAdapter';

export default function GlobalPartyInviteManager() {
  const { user: authUser } = useAuth();
  const [user, setUser] = useState(authUser || null);
  const [incomingInvites, setIncomingInvites] = useState([]);
  const [kickedPopup, setKickedPopup] = useState(false);
  const [disbandedPopup, setDisbandedPopup] = useState(false);

  // Track party membership to detect kick
  const prevPartyIdRef = useRef(null);
  const prevMemberIdsRef = useRef([]);
  const isInitialRef = useRef(true);

  useEffect(() => {
    if (authUser) {
      setUser(authUser);
    } else {
      User.me().then(u => setUser(u)).catch(() => {});
    }
  }, [authUser]);

  // ── Fetch Pending Invites from Supabase ──────────────────────
  const fetchPendingInvites = useCallback(async () => {
    if (!user) return;
    try {
      const myIds = getAllUserIds(user);
      if (!myIds.length) return;

      const { data, error } = await supabase
        .from('party_invites')
        .select('*')
        .in('recipient_id', myIds)
        .eq('status', 'pending')
        .order('timestamp', { ascending: false });

      if (!error && Array.isArray(data)) {
        const now = Date.now();
        const validInvites = data.filter(i => {
          const isExpired = (now - (i.timestamp || 0)) > 5 * 60 * 1000;
          if (isExpired && i.id) {
            supabase.from('party_invites').update({ status: 'expired' }).eq('id', i.id).then();
            return false;
          }
          return true;
        });

        setIncomingInvites(prev => {
          const map = new Map();
          validInvites.forEach(inv => map.set(inv.id, inv));
          return Array.from(map.values());
        });
      }
    } catch (err) {
      console.warn('[GlobalPartyInviteManager] fetch error:', err);
    }
  }, [user]);

  // ── Realtime listener for party invites ──────────────────────
  useEffect(() => {
    if (!user) return;

    fetchPendingInvites();

    const myIds = getAllUserIds(user);

    // 1. Supabase Postgres Changes & Broadcast Channel
    const channel = supabase.channel(`user_party_invites_${user.id}_${Date.now()}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'party_invites'
      }, (payload) => {
        const row = payload.new || payload.old;
        if (row && myIds.includes(row.recipient_id)) {
          fetchPendingInvites();
        }
      })
      .on('broadcast', { event: 'party_invite' }, ({ payload }) => {
        if (payload && myIds.includes(payload.recipient_id)) {
          try {
            const chime = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3');
            chime.volume = 0.6;
            chime.play().catch(() => {});
          } catch {}

          setIncomingInvites(prev => {
            if (prev.some(x => x.id === payload.id)) return prev;
            return [payload, ...prev];
          });
        }
      })
      .subscribe();

    // 2. Fallback periodic check every 5 seconds
    const interval = setInterval(fetchPendingInvites, 5000);

    // 3. Fallback Firestore onSnapshot
    let unsubFirestore = () => {};
    try {
      const q = query(
        collection(db, 'party_invites'),
        where('recipient_id', '==', user.id),
        where('status', '==', 'pending')
      );
      unsubFirestore = onSnapshot(q, (snap) => {
        if (!snap.empty) {
          fetchPendingInvites();
        }
      }, () => {});
    } catch {}

    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
      unsubFirestore();
    };
  }, [user, fetchPendingInvites]);

  // ── Party membership watcher — detect kick ─────────────────
  useEffect(() => {
    if (!user?.id) return;

    const q = query(
      collection(db, 'parties'),
      where('members', 'array-contains', user.id)
    );

    const unsubscribe = onSnapshot(q, (snap) => {
      if (!snap.empty) {
        const partyDoc = snap.docs[0];
        const partyId = partyDoc.id;
        const partyData = partyDoc.data();
        const members = partyData.members || [];

        if (partyData.status === 'disbanded') {
          window.__partyWasDisbanded = true;
        }

        prevPartyIdRef.current = partyId;
        prevMemberIdsRef.current = members;
        isInitialRef.current = false;
      } else {
        // Not in any party
        if (!isInitialRef.current && prevPartyIdRef.current) {
          if (!window.__partyLeaveVoluntary) {
            if (window.__partyWasDisbanded) {
              setDisbandedPopup(true);
            } else {
              const pId = prevPartyIdRef.current;
              getDoc(doc(db, 'parties', pId)).then(partyDoc => {
                 if (!partyDoc.exists()) {
                     setDisbandedPopup(true);
                 } else {
                     setKickedPopup(true);
                 }
              }).catch(() => setKickedPopup(true));
            }
          }
          window.__partyLeaveVoluntary = false;
          window.__partyWasDisbanded = false;
        }
        prevPartyIdRef.current = null;
        prevMemberIdsRef.current = [];
        isInitialRef.current = false;
      }
    }, () => {});

    return () => unsubscribe();
  }, [user?.id]);

  const handleAccept = async (invite) => {
    try {
      // 1. Mark invite as accepted in Supabase & Firestore
      await PartyInvite.update(invite.id, { status: 'accepted' });
      supabase.from('party_invites').update({ status: 'accepted' }).eq('id', invite.id).then();
      setDoc(doc(db, 'party_invites', invite.id), { status: 'accepted' }, { merge: true }).catch(() => {});

      // 2. Fetch party from Supabase first, fallback to Firestore
      let party = null;
      const { data: sbParty } = await supabase.from('parties').select('*').eq('id', invite.party_id).maybeSingle();
      if (sbParty) {
        party = sbParty;
      } else {
        party = await Party.get(invite.party_id);
      }

      if (!party || party.status === 'disbanded') {
        toast.error("This party no longer exists or was disbanded.");
        setIncomingInvites(prev => prev.filter(i => i.id !== invite.id));
        return;
      }
      
      const currentMembers = Array.isArray(party.members) ? party.members : [];
      if (currentMembers.length >= (party.settings?.max_members || 10)) {
        toast.error("Party is full (10/10)!");
        setIncomingInvites(prev => prev.filter(i => i.id !== invite.id));
        return;
      }

      const updatedMembers = currentMembers.includes(user.id) 
        ? currentMembers 
        : [...currentMembers, user.id];

      // 3. Update party in Supabase & Firestore
      await supabase.from('parties').update({
        members: updatedMembers,
        updated_at: new Date().toISOString()
      }).eq('id', party.id);

      Party.update(party.id, { members: updatedMembers }).catch(() => {});
      setDoc(doc(db, 'parties', party.id), { members: updatedMembers }, { merge: true }).catch(() => {});

      // 4. Update current user's current_party_id in users table
      await supabase.from('users').update({
        current_party_id: party.id
      }).eq('id', user.id);

      // 5. Cache party locally for instant render without flicker
      const fullUpdatedParty = { ...party, members: updatedMembers };
      localStorage.setItem('current_party_id', party.id);
      localStorage.setItem(`bh_active_party_${user.id}`, JSON.stringify(fullUpdatedParty));

      // 6. Broadcast to party channel so existing members update immediately
      supabase.channel(`party_room_broadcaster_${party.id}`).send({
        type: 'broadcast',
        event: 'party_members_changed',
        payload: {
          partyId: party.id,
          newMemberId: user.id,
          newMemberName: user.ign || user.full_name || 'Teammate'
        }
      }).catch(() => {});

      // 7. Remove from pending invites
      setIncomingInvites(prev => prev.filter(i => i.id !== invite.id));

      toast.success("Joined party!");

      // 8. Open the party drawer
      window.dispatchEvent(new CustomEvent('open-party-drawer'));
    } catch (e) {
      console.error("[GlobalPartyInviteManager] handleAccept error:", e);
      toast.error("Failed to accept invite");
    }
  };

  const handleDecline = async (invite) => {
    try {
      await PartyInvite.update(invite.id, { status: 'rejected' });
      supabase.from('party_invites').update({ status: 'rejected' }).eq('id', invite.id).then();
      setDoc(doc(db, 'party_invites', invite.id), { status: 'rejected' }, { merge: true }).catch(() => {});
      setIncomingInvites(prev => prev.filter(i => i.id !== invite.id));
    } catch (e) {
      console.error("[GlobalPartyInviteManager] handleDecline error:", e);
      setIncomingInvites(prev => prev.filter(i => i.id !== invite.id));
    }
  };

  if (!user) return null;

  return (
    <>
      {/* ── Party Invite Popups ── */}
      <div className="fixed bottom-24 right-4 z-[9999] flex flex-col gap-3 pointer-events-none">
        <AnimatePresence>
          {incomingInvites.map(inv => (
            <motion.div
              key={inv.id}
              initial={{ opacity: 0, x: 50, scale: 0.9 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.1 } }}
              className="bg-black/95 backdrop-blur-xl border border-[#F35F03]/40 p-4 rounded-2xl shadow-[0_8px_30px_rgba(243,95,3,0.3)] flex flex-col gap-3 w-80 pointer-events-auto"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-[#F35F03]/20 rounded-full flex items-center justify-center border border-[#F35F03]/40 flex-shrink-0">
                  <Users className="w-5 h-5 text-[#F35F03]" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-white text-sm font-black uppercase tracking-wider">Party Invite</p>
                  <p className="text-xs text-gray-400 truncate">
                    <span className="text-[#F35F03] font-bold">{inv.sender_name || 'A Friend'}</span> invited you
                  </p>
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => handleDecline(inv)}
                  className="px-3 py-2 bg-white/5 hover:bg-white/10 active:scale-95 border border-white/10 rounded-xl text-xs font-black text-gray-400 hover:text-white uppercase tracking-wider transition-all cursor-pointer"
                >
                  Decline
                </button>
                <button
                  type="button"
                  onClick={() => handleAccept(inv)}
                  className="px-3 py-2 bg-[#F35F03] hover:bg-[#ff6e1a] active:scale-95 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-[0_0_15px_rgba(243,95,3,0.4)] transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" /> Accept
                </button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* ── Kicked from Party Popup ── */}
      <AnimatePresence>
        {kickedPopup && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[9999] bg-black/80 backdrop-blur-sm flex items-center justify-center p-6"
          >
            <motion.div
              initial={{ scale: 0.8, y: 30 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.8, y: 30 }}
              transition={{ type: 'spring', damping: 28, stiffness: 450 }}
              className="bg-[#0d0d12] border border-red-500/30 rounded-3xl p-8 max-w-sm w-full text-center shadow-[0_0_60px_rgba(220,38,38,0.25)] flex flex-col items-center"
            >
              <div className="w-20 h-20 bg-red-500/10 rounded-full flex items-center justify-center mb-5 border-2 border-red-500/20">
                <ShieldOff className="w-10 h-10 text-red-400" />
              </div>
              <h2 className="text-2xl font-black text-white uppercase tracking-widest mb-2">Kicked!</h2>
              <p className="text-gray-400 text-sm mb-8 leading-relaxed">
                The party leader has removed you from the squad.
              </p>
              <button
                onClick={() => setKickedPopup(false)}
                className="w-full py-4 rounded-xl bg-red-600 hover:bg-red-500 active:scale-95 text-white font-black text-sm uppercase tracking-widest transition-all shadow-[0_0_25px_rgba(220,38,38,0.4)]"
              >
                Understood
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {disbandedPopup && (
          <motion.div
            initial={{ opacity: 0, backdropFilter: 'blur(0px)' }}
            animate={{ opacity: 1, backdropFilter: 'blur(12px)' }}
            exit={{ opacity: 0, backdropFilter: 'blur(0px)' }}
            className="fixed inset-0 z-[9999] bg-black/80 flex items-center justify-center p-6"
          >
            <motion.div
              initial={{ scale: 0.8, y: 30 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.8, y: 30 }}
              transition={{ type: 'spring', damping: 28, stiffness: 450 }}
              className="bg-[#0d0d12] border border-orange-600/30 rounded-3xl p-8 max-w-sm w-full text-center shadow-[0_0_60px_rgba(243,95,3,0.25)] flex flex-col items-center"
            >
              <div className="w-20 h-20 bg-orange-600/10 rounded-full flex items-center justify-center mb-5 border-2 border-orange-600/20">
                <ShieldOff className="w-10 h-10 text-orange-500" />
              </div>
              <h2 className="text-2xl font-black text-white uppercase tracking-widest mb-2">Disbanded!</h2>
              <p className="text-gray-400 text-sm mb-8 leading-relaxed">
                The party leader has completely deleted the squad.
              </p>
              <button
                onClick={() => setDisbandedPopup(false)}
                className="w-full py-4 rounded-xl bg-orange-700 hover:bg-orange-600 active:scale-95 text-white font-black text-sm uppercase tracking-widest transition-all shadow-[0_0_25px_rgba(243,95,3,0.4)]"
              >
                Understood
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
