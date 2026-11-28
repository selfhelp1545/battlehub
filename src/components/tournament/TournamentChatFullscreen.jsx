import React from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import SharedChatInterface from "@/components/chat/SharedChatInterface";
import { useRegisterBackHandler } from "@/lib/backNavigation";

export default function TournamentChatFullscreen({ tournament, user, isRegistered, onClose }) {
  useRegisterBackHandler(Boolean(tournament), onClose);
  if (!tournament) return null;

  const tournamentAvatar = tournament?.logo_url || tournament?.banner_url || tournament?.thumbnail_url || tournament?.banner_image || tournament?.game_image || null;

  return createPortal(
    <div 
      className="fixed inset-0 h-full w-full z-[999999] overflow-hidden" 
      style={{ contain: "strict", isolation: "isolate" }}
    >
      <motion.div 
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "tween", ease: [0.16, 1, 0.3, 1], duration: 0.22 }}
        style={{ willChange: "transform", WebkitBackfaceVisibility: "hidden", backfaceVisibility: "hidden" }}
        className="w-full h-full bg-gray-950 flex flex-col overflow-hidden"
      >
      <SharedChatInterface
        roomType="tournament"
        roomId={tournament.id}
        roomTitle={tournament.title}
        roomAvatar={tournamentAvatar}
        isClosed={tournament.status === "Completed" || tournament.status === "Cancelled"}
        isRegistered={isRegistered || user?.role === 'admin' || user?.email === 'shopecdiv@gmail.com'}
        onShrink={onClose}
        user={user}
      />
      </motion.div>
    </div>,
    document.body
  );
}
