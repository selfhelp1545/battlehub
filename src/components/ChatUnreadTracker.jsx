import { useEffect } from "react";
import { GlobalChat as ChatEntity } from "@/entities/GlobalChat";
import { User } from "@/entities/User";
import { createPageUrl } from "@/utils";

// This component runs in Layout to track unread chats
export default function ChatUnreadTracker() {
  useEffect(() => {
    const checkNewChats = async () => {
      // Don't run if on chat page
      if (window.location.pathname === createPageUrl("Community")) {
        return;
      }

      try {
        if (typeof document !== 'undefined' && document.hidden) return;

        const user = await User.me().catch(() => null);
        if (!user) return;

        const lastSeen = parseInt(localStorage.getItem('lastChatSeen') || '0');
        
        // Get recent messages (lightweight 15 count)
        const recentChats = await ChatEntity.list("-created_date", 15).catch(() => []);
        
        // Count new messages from other users
        const newCount = recentChats.filter(m => 
          new Date(m.created_date).getTime() > lastSeen && 
          m.user_id !== user.id && 
          !m.is_deleted
        ).length;
        
        localStorage.setItem('unreadChatCount', newCount.toString());
      } catch (e) {
        // Silent fail
      }
    };

    // Check once on mount and then every 60 seconds while visible
    checkNewChats();
    const interval = setInterval(checkNewChats, 60000);
    
    return () => clearInterval(interval);
  }, []);

  return null;
}