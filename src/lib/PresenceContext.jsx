import React, { createContext, useContext, useEffect, useState, useMemo, useCallback } from 'react';
import { 
  initPresenceTracker, 
  cleanupPresenceTracker, 
  subscribeToPresence, 
  isUserOnline as checkPresenceIsOnline, 
  getPresenceUserIds,
  getLastSeen as getPresenceLastSeen,
  getOnlineCount,
  markUserOnline,
  markUserOffline
} from './presenceManager';
import { useAuth } from './AuthContext';

const PresenceContext = createContext({
  onlineUserIds: new Set(),
  isOnline: () => false,
  getLastSeen: () => null,
  onlineCount: 0,
  markOnline: () => {},
  markOffline: () => {}
});

export const PresenceProvider = ({ children }) => {
  const { user } = useAuth();
  const [onlineUserIds, setOnlineUserIds] = useState(() => getPresenceUserIds());
  const [presenceTick, setPresenceTick] = useState(0);

  // Initialize presence tracking for logged-in user
  useEffect(() => {
    if (user?.id) {
      initPresenceTracker(user);
    } else {
      cleanupPresenceTracker();
    }
  }, [user?.id, user?.auth_id]);

  // Subscribe to live WebSocket presence joins, leaves, and database changes
  useEffect(() => {
    const unsubscribe = subscribeToPresence((newSet) => {
      setOnlineUserIds(new Set(newSet));
      setPresenceTick(t => t + 1);
    });
    return unsubscribe;
  }, []);

  const isOnline = useCallback((userOrId) => {
    return checkPresenceIsOnline(userOrId);
  }, [onlineUserIds, presenceTick]);

  const getLastSeen = useCallback((userOrId) => {
    return getPresenceLastSeen(userOrId);
  }, [onlineUserIds, presenceTick]);

  const value = useMemo(() => ({
    onlineUserIds,
    isOnline,
    getLastSeen,
    onlineCount: onlineUserIds.size,
    markOnline: markUserOnline,
    markOffline: markUserOffline,
    presenceTick
  }), [onlineUserIds, isOnline, getLastSeen, presenceTick]);

  return (
    <PresenceContext.Provider value={value}>
      {children}
    </PresenceContext.Provider>
  );
};

export const usePresence = () => useContext(PresenceContext);
