import React, { useState, useEffect, useMemo } from "react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { db } from '@/lib/supabaseAdapter';
import { doc, setDoc, onSnapshot, query, collection, where, orderBy, limit } from '@/lib/supabaseAdapter';
import SharedChatInterface from "@/components/chat/SharedChatInterface";
import { useHideBottomNav } from "@/utils/bottomNavManager";

export default function PlayerOrganiserSupportModal({
  isOpen,
  onClose,
  tournament,
  currentUser,
  userRegistration
}) {
  const tournamentId = String(tournament?.id || "");
  const organiserId = String(tournament?.created_by || tournament?.organiser_id || tournament?.organizer_id || tournament?.hosted_by || "");
  const organiserName = tournament?.organizer_name || tournament?.created_by_name || "Tournament Organiser";
  const chatId = `support_${tournamentId}_${currentUser?.id || ""}`;

  // Calculate 48-hour completion window prioritizing concluded/end fields
  const completedTimestamp = 
    tournament?.completed_at 
    || tournament?.ended_at 
    || tournament?.end_time 
    || tournament?.end_date 
    || (String(tournament?.status || "").toLowerCase() === "completed" ? (tournament?.updated_at || tournament?.date_time) : null)
    || tournament?.date_time 
    || tournament?.date;

  const { isWithin48h, hoursRemaining } = useMemo(() => {
    if (!completedTimestamp) return { isWithin48h: true, hoursRemaining: 48 };
    const finishTime = new Date(completedTimestamp).getTime();
    if (isNaN(finishTime)) return { isWithin48h: true, hoursRemaining: 48 };
    
    const now = Date.now();
    const twoDaysMs = 48 * 60 * 60 * 1000;
    // If the finishTime is in the future, full 48h support window is open
    if (finishTime >= now) {
      return { isWithin48h: true, hoursRemaining: 48 };
    }
    const diff = finishTime + twoDaysMs - now;
    
    if (diff <= 0) return { isWithin48h: false, hoursRemaining: 0 };
    return { isWithin48h: true, hoursRemaining: Math.ceil(diff / (1000 * 60 * 60)) };
  }, [completedTimestamp]);

  // Manage hide-bottom-nav for full immersion and preventing bottom nav from overlapping drawer / chat input
  useHideBottomNav(isOpen, "player-organiser-support-modal");

  // Ensure support ticket record exists in Firestore for the Organiser Dashboard
  useEffect(() => {
    if (!isOpen || !tournamentId || !currentUser?.id) return;

    const ticketRef = doc(db, "support_tickets", chatId);
    const now = new Date().toISOString();

    setDoc(ticketRef, {
      id: chatId,
      tournament_id: tournamentId,
      tournament_title: tournament?.title || "Tournament",
      tournament_date: tournament?.date || tournament?.date_time || now,
      organiser_id: organiserId,
      organiser_name: organiserName,
      user_id: currentUser.id,
      user_name: currentUser.full_name || currentUser.name || "Player",
      user_ign: currentUser.ign || userRegistration?.team_leader_ign || "Player",
      user_avatar: currentUser.avatar_url || "",
      user_game_uid: currentUser.game_uid || currentUser.ff_uid || userRegistration?.team_leader_uid || "",
      user_team_name: userRegistration?.team_name || "Participant",
      user_slot: userRegistration?.slot_number || userRegistration?.slot || null,
      ticket_type: "organiser_support",
      subject: `Support: ${tournament?.title || "Tournament"}`,
      category: "Tournament Support",
      status: "Open",
      updated_at: now
    }, { merge: true }).catch(err => {
      console.error("Error creating/updating support ticket:", err);
    });
  }, [isOpen, tournamentId, currentUser?.id, organiserId, organiserName, chatId, userRegistration]);

  // Sync latest message from SharedChatInterface into support_tickets for Organiser's preview
  useEffect(() => {
    if (!isOpen || !tournamentId || !currentUser?.id) return;

    const q = query(
      collection(db, "group_chat_messages"),
      where("group_id", "==", chatId),
      orderBy("created_at", "desc"),
      limit(1)
    );

    const unsub = onSnapshot(q, (snap) => {
      if (!snap.empty) {
        const last = snap.docs[0].data();
        const ticketRef = doc(db, "support_tickets", chatId);
        setDoc(ticketRef, {
          last_message: last.text || (last.media_url ? "📎 Attachment" : "Message"),
          last_message_sender: last.sender_name || last.sender_ign || "Player",
          updated_at: last.created_at || new Date().toISOString()
        }, { merge: true }).catch(() => {});
      }
    });

    return () => unsub();
  }, [isOpen, tournamentId, currentUser?.id, chatId]);

  const tournamentContext = useMemo(() => ({
    id: tournamentId,
    title: tournament?.title || "Tournament",
    date_time: tournament?.date_time || tournament?.date || (completedTimestamp ? new Date(completedTimestamp).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : null),
    team_name: userRegistration?.team_name || null,
    slot: userRegistration?.slot_number || userRegistration?.slot || null,
  }), [tournamentId, tournament, completedTimestamp, userRegistration]);

  if (!currentUser) return null;

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent
        side="right"
        className="] w-full sm:w-[480px] sm:max-w-md h-full bg-slate-950 border-l border-slate-800 p-0 flex flex-col overflow-hidden [&>button]:hidden text-white shadow-2xl"
      >
        {/* Full SharedChatInterface Messaging System with clean single header */}
        <div className="flex-1 min-h-0 flex flex-col relative bg-slate-950">
          <SharedChatInterface
            roomType="group"
            groupId={chatId}
            roomTitle={`${organiserName} (Organiser)`}
            customSubtitle={isWithin48h ? `${hoursRemaining}h remaining • Support Window` : 'Support Window Expired'}
            disableCalling={true}
            tournamentContext={tournamentContext}
            user={currentUser}
            onShrink={onClose}
            isClosed={!isWithin48h}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
