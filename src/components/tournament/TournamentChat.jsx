import React from "react";
import SharedChatInterface from "@/components/chat/SharedChatInterface";

export default function TournamentChat({ tournament, user, isRegistered, onExpand }) {
  const tournamentAvatar = tournament?.logo_url || tournament?.banner_url || tournament?.thumbnail_url || tournament?.banner_image || tournament?.game_image || null;

  return (
    <div className="flex flex-col h-full bg-gray-950 rounded-2xl overflow-hidden border border-gray-800/80">
      <SharedChatInterface
        roomType="tournament"
        roomId={tournament?.id}
        roomTitle={tournament?.title}
        roomAvatar={tournamentAvatar}
        isClosed={tournament?.status === "Completed" || tournament?.status === "Cancelled"}
        isRegistered={isRegistered || user?.role === 'admin' || user?.email === 'shopecdiv@gmail.com'}
        onExpand={onExpand}
        user={user}
      />
    </div>
  );
}