import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, X, Trash2, Copy, Check, CheckCheck, Inbox } from "lucide-react";
import { format } from "date-fns";
import { motion, AnimatePresence, useMotionValue, useTransform } from "framer-motion";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/lib/AuthContext";
import { useHideBottomNav } from "@/utils/bottomNavManager";
import { toast } from "sonner";
import { useRegisterBackHandler } from "@/lib/backNavigation";

function formatNotifDate(dateStr) {
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "Recently";
    return format(d, "MMM d, h:mm a");
  } catch {
    return "Recently";
  }
}

function extractRoomCredentials(text = "") {
  if (!text) return null;
  const roomMatch = text.match(/(?:Room ID|Room Code)\s*:\s*([A-Za-z0-9_]+)/i);
  const passMatch = text.match(/(?:Password|Pass)\s*:\s*([A-Za-z0-9_]+)/i);
  if (roomMatch) {
    return {
      roomId: roomMatch[1].trim(),
      password: passMatch ? passMatch[1].trim() : null
    };
  }
  return null;
}

// Swipeable notification item
function SwipeableNotificationItem({
  notif,
  onMarkAsRead,
  onDelete,
  onCopy,
  copiedKey,
  onNavigate
}) {
  const credentials = extractRoomCredentials(notif.message);
  const isUnread = !notif.read;
  const [isDismissed, setIsDismissed] = useState(false);

  // Framer motion values to control drag and reveal red trash ONLY while dragging
  const x = useMotionValue(0);
  const deleteOpacity = useTransform(x, [-90, -15, 0, 15, 90], [1, 0.4, 0, 0.4, 1]);

  const handleDragEnd = (event, info) => {
    // If swiped horizontally past 80px in either direction or flicked fast
    if (Math.abs(info.offset.x) > 80 || Math.abs(info.velocity.x) > 400) {
      setIsDismissed(true);
      setTimeout(() => {
        onDelete(notif.id);
      }, 180);
    }
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.2 }}
      className="relative overflow-hidden bg-black select-none"
    >
      {/* Background red trash layer: ONLY visible when dragging! (opacity: 0 on hover/rest) */}
      <motion.div
        style={{ opacity: deleteOpacity }}
        className="absolute inset-0 bg-red-600 flex items-center justify-between px-6 text-white pointer-events-none"
      >
        <Trash2 className="w-4 h-4" />
        <Trash2 className="w-4 h-4" />
      </motion.div>

      {/* Foreground Draggable Notification Row */}
      <motion.div
        style={{ x }}
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.8}
        onDragEnd={handleDragEnd}
        animate={isDismissed ? { x: 380, opacity: 0 } : undefined}
        transition={{ type: "spring", stiffness: 400, damping: 30 }}
        onClick={() => {
          if (isDismissed) return;
          onMarkAsRead(notif);
          if (notif.action_url) {
            onNavigate(notif.action_url);
          }
        }}
        className={`relative px-4 py-3.5 sm:px-5 sm:py-4 transition-colors duration-150 cursor-grab active:cursor-grabbing touch-pan-y flex items-start gap-3 ${
          isUnread 
            ? "bg-[#0d0906] hover:bg-[#16100b]" 
            : "bg-black hover:bg-[#111113]"
        }`}
      >
        {/* Glowing Unread Dot or alignment spacer */}
        <div className="pt-1.5 shrink-0">
          {isUnread ? (
            <span className="block w-2 h-2 rounded-full bg-[#F35F03] shadow-[0_0_8px_#F35F03]" />
          ) : (
            <span className="block w-2 h-2 rounded-full bg-transparent" />
          )}
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          {/* Top row: Minimal category tag & close 'x' */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#F35F03]">
              {notif.type || "MATCH UPDATE"}
            </span>

            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onDelete(notif.id, e);
              }}
              className="text-zinc-500 hover:text-red-400 p-0.5 rounded transition-colors"
              title="Delete"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Title */}
          <h4 className="font-bold text-white text-[13.5px] mt-0.5 leading-snug">
            {notif.title}
          </h4>

          {/* Message / Credentials (Seamless, no extra box!) */}
          {credentials ? (
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
              <span className="font-mono text-zinc-300">
                <span className="text-zinc-500">Room ID: </span>
                <strong className="text-white font-bold">{credentials.roomId}</strong>
              </span>
              {credentials.password && (
                <span className="font-mono text-zinc-300">
                  <span className="text-zinc-500">| Password: </span>
                  <strong className="text-amber-400 font-bold">{credentials.password}</strong>
                </span>
              )}
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => onCopy(credentials.roomId, `room-${notif.id}`, 'Room ID', e)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#F35F03] hover:text-[#ff761f] transition-colors ml-1"
              >
                {copiedKey === `room-${notif.id}` ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span className="text-emerald-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy ID</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            notif.message && (
              <p className="text-zinc-400 text-xs whitespace-pre-wrap leading-relaxed mt-1">
                {notif.message}
              </p>
            )
          )}

          {/* Timestamp */}
          <p className="text-zinc-600 text-[10px] font-medium mt-1.5">
            {formatNotifDate(notif.created_date)}
          </p>
        </div>
      </motion.div>
    </motion.div>
  );
}

// Local persistent dismissed notifications helpers (WhatsApp/Telegram standard)
const getDismissedNotifIds = (uId) => {
  if (!uId) return new Set();
  try {
    const raw = localStorage.getItem(`bh_dismissed_notifs_${uId}`);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
};

const saveDismissedNotifId = (uId, notifId) => {
  if (!uId || !notifId) return;
  try {
    const set = getDismissedNotifIds(uId);
    set.add(String(notifId));
    const arr = Array.from(set).slice(-250);
    localStorage.setItem(`bh_dismissed_notifs_${uId}`, JSON.stringify(arr));
  } catch {}
};

const saveMultipleDismissedNotifIds = (uId, notifIds) => {
  if (!uId || !notifIds || notifIds.length === 0) return;
  try {
    const set = getDismissedNotifIds(uId);
    notifIds.forEach(id => set.add(String(id)));
    const arr = Array.from(set).slice(-250);
    localStorage.setItem(`bh_dismissed_notifs_${uId}`, JSON.stringify(arr));
  } catch {}
};

export default function NotificationBell({ user: propUser }) {
  const { user: authUser } = useAuth();
  const currentUser = propUser || authUser;
  const [notifications, setNotifications] = useState([]);
  const [showPanel, setShowPanel] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [copiedKey, setCopiedKey] = useState(null);
  const navigate = useNavigate();

  // Hide bottom navigation whenever notification panel is open
  useHideBottomNav(showPanel, 'notifications-panel');
  useRegisterBackHandler(Boolean(showPanel), () => setShowPanel(false));

  const fetchNotifications = async () => {
    const uId = currentUser?.id;
    const authId = currentUser?.auth_id || uId;
    if (!uId && !authId) return;

    try {
      // Strictly fetch user's notifications + verified broadcast notifications (NEVER empty user_id)
      const filters = ['user_id.is.null'];
      if (uId) filters.push(`user_id.eq.${uId}`);
      if (authId && authId !== uId) filters.push(`user_id.eq.${authId}`);

      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .or(filters.join(','))
        .order('created_date', { ascending: false })
        .limit(50);

      if (!error && data) {
        const activeUserId = uId || authId;
        const dismissedSet = getDismissedNotifIds(activeUserId);

        // 1. Filter out persistently dismissed notifications
        const activeRows = data.filter(n => !dismissedSet.has(String(n.id)));

        // 2. Strict in-memory deduplication (prevent identical title + message duplicates from flooding the drawer)
        const seen = new Set();
        const deduplicated = [];
        for (const n of activeRows) {
          const cleanTitle = (n.title || '').trim();
          const cleanMsg = (n.message || '').trim();
          const dedupeKey = `${cleanTitle}::${cleanMsg}`;
          if (!seen.has(dedupeKey)) {
            seen.add(dedupeKey);
            deduplicated.push(n);
          }
        }

        const normalized = deduplicated.map(n => ({
          ...n,
          read: Boolean(n.is_read || n.read),
          title: n.title || 'Notification',
          message: n.message || '',
          created_date: n.created_date || n.created_at || new Date().toISOString()
        }));

        setNotifications(normalized);
        setUnreadCount(normalized.filter(n => !n.read).length);
      }
    } catch (e) {
      console.warn("Notifications fetch error:", e);
    }
  };

  useEffect(() => {
    fetchNotifications();

    const handleRefresh = () => fetchNotifications();
    window.addEventListener("refresh_notifications", handleRefresh);

    return () => {
      window.removeEventListener("refresh_notifications", handleRefresh);
    };
  }, [currentUser?.id, currentUser?.auth_id]);

  const markAsRead = async (notification) => {
    if (!notification.read) {
      setNotifications(prev => prev.map(n => n.id === notification.id ? { ...n, read: true } : n));
      setUnreadCount(prev => Math.max(0, prev - 1));
      try {
        await supabase.from('notifications').update({ is_read: true }).eq('id', notification.id);
      } catch (e) {
        console.warn("markAsRead error:", e);
      }
    }
  };

  const markAllAsRead = async () => {
    const unread = notifications.filter(n => !n.read);
    if (unread.length === 0) return;
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    setUnreadCount(0);
    try {
      const unreadIds = unread.map(n => n.id);
      await supabase.from('notifications').update({ is_read: true }).in('id', unreadIds);
      toast.success("All marked as read");
    } catch (e) {
      console.warn("markAllAsRead error:", e);
    }
  };

  // Instant mobile-safe Clear All (No blocking window.confirm which fails on Android WebView!)
  const clearAll = async () => {
    if (notifications.length === 0) return;
    const toDeleteIds = notifications.map(n => n.id);
    const activeUserId = currentUser?.id || currentUser?.auth_id;

    // Persist dismissed IDs locally so they NEVER reappear even across reboots
    saveMultipleDismissedNotifIds(activeUserId, toDeleteIds);

    setNotifications([]);
    setUnreadCount(0);
    toast.success("All notifications cleared");

    try {
      await supabase.from('notifications').delete().in('id', toDeleteIds);
    } catch (e) {
      console.warn("clearAll Supabase error:", e);
    }
  };

  // Delete / Dismiss individual notification item
  const deleteNotification = async (id, e) => {
    if (e) e.stopPropagation();
    const activeUserId = currentUser?.id || currentUser?.auth_id;

    // Persist dismissed ID locally so it NEVER reappears
    saveDismissedNotifId(activeUserId, id);

    setNotifications(prev => prev.filter(n => n.id !== id));
    setUnreadCount(prev => Math.max(0, prev - 1));

    try {
      await supabase.from('notifications').delete().eq('id', id);
    } catch (e) {
      console.warn("deleteNotification Supabase error:", e);
    }
  };

  const handleCopy = (text, key, label, e) => {
    if (e) e.stopPropagation();
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success(`${label} copied!`);
    setTimeout(() => {
      setCopiedKey(null);
    }, 2000);
  };

  if (!currentUser) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setShowPanel(prev => !prev)}
        className="relative flex items-center justify-center h-full pl-1.5 pr-1 sm:px-2.5 rounded-xl sm:rounded-full hover:bg-white/10 active:bg-white/20 active:scale-95 transition-all cursor-pointer outline-none select-none touch-manipulation [-webkit-tap-highlight-color:transparent] z-20 pointer-events-auto"
        title="Notifications"
        aria-label="Notifications"
      >
        <div className="relative pointer-events-none flex items-center justify-center w-8 h-9 sm:w-10 sm:h-10">
          <div className="relative">
            <Bell className="w-6 h-6 text-zinc-100 hover:text-white transition-colors" strokeWidth={2} />
            {unreadCount > 0 && (
              <span className="absolute -top-1.5 -right-2 bg-[#F35F03] text-white text-[10px] font-black px-1.5 min-w-[17px] h-[17px] rounded-full flex items-center justify-center leading-none pointer-events-none">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </div>
        </div>
      </button>

      {createPortal(
        <AnimatePresence>
          {showPanel && (
            <>
              {/* Backdrop */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-[9998] bg-black/80 backdrop-blur-sm"
                onClick={() => setShowPanel(false)}
              />

              {/* Seamless Drawer Container */}
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 28, stiffness: 240 }}
                className="fixed top-0 right-0 bottom-0 w-full sm:w-[400px] z-[9999] flex flex-col shadow-2xl overflow-hidden bg-black border-l border-white/10"
              >
                {/* Header */}
                <div className="p-4 sm:px-5 sm:py-3.5 border-b border-white/[0.08] flex items-center justify-between bg-black/95 backdrop-blur-md sticky top-0 z-10">
                  <div className="flex items-center gap-2.5">
                    <h3 className="font-black text-white text-base tracking-wider uppercase">
                      NOTIFICATIONS
                    </h3>
                    {unreadCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-[#F35F03] text-white text-[11px] font-black">
                        {unreadCount}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {unreadCount > 0 && (
                      <button
                        onClick={markAllAsRead}
                        className="h-8 px-2.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-300 hover:text-white text-xs font-bold transition-all flex items-center gap-1 active:scale-95"
                        title="Mark all as read"
                      >
                        <CheckCheck className="w-3.5 h-3.5 text-[#F35F03]" />
                        <span className="hidden xs:inline">Read All</span>
                      </button>
                    )}

                    {notifications.length > 0 && (
                      <button
                        onClick={clearAll}
                        className="h-8 px-3 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-400 hover:text-red-400 text-xs font-medium transition-all flex items-center gap-1.5 active:scale-95"
                        title="Clear all notifications"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Clear All</span>
                      </button>
                    )}

                    <button
                      onClick={() => setShowPanel(false)}
                      className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white transition-all active:scale-95"
                      title="Close"
                      aria-label="Close"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Seamless Swipeable Notifications List */}
                <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
                  {notifications.length === 0 ? (
                    <div className="p-8 text-center text-zinc-500 flex flex-col items-center justify-center h-full min-h-[360px]">
                      <div className="w-14 h-14 rounded-full bg-zinc-900/60 border border-white/10 flex items-center justify-center mb-3">
                        <Inbox className="w-7 h-7 text-zinc-600" />
                      </div>
                      <p className="text-white font-bold text-sm">All caught up!</p>
                      <p className="text-zinc-500 text-xs mt-1">No notifications right now.</p>
                    </div>
                  ) : (
                    <AnimatePresence initial={false}>
                      {notifications.map((notif) => (
                        <SwipeableNotificationItem
                          key={notif.id}
                          notif={notif}
                          onMarkAsRead={markAsRead}
                          onDelete={deleteNotification}
                          onCopy={handleCopy}
                          copiedKey={copiedKey}
                          onNavigate={(url) => {
                            setShowPanel(false);
                            navigate(url);
                          }}
                        />
                      ))}
                    </AnimatePresence>
                  )}
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
