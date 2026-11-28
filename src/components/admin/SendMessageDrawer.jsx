import { supabase } from "@/lib/supabaseClient";
import { getCanonicalDirectChatKey } from "@/lib/utils";

import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { X, Send, Users, Loader2, MessageSquare, Mail, Trophy, CheckCircle2, Search, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Registration } from "@/entities/Registration";
import { PlayerMessage } from "@/entities/PlayerMessage";
import { Notification } from "@/entities/Notification";
import { User } from "@/entities/User";
import { Tournament } from "@/entities/Tournament";
import { SendEmail } from "@/api/integrations";
import { createPageUrl } from "@/utils";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { db, doc, collection, query, where, orderBy, limit, startAfter, startAt, limitToLast, getDoc, getDocs, onSnapshot, writeBatch, serverTimestamp, arrayUnion, arrayRemove, Timestamp, setDoc, updateDoc, deleteDoc, addDoc, increment } from '@/lib/supabaseAdapter';


// Dummy Firebase stubs
const auth = { currentUser: null };



export default function SendMessageDrawer({ tournament, onClose }) {
  const { user: currentUser } = useAuth();
  const [registrations, setRegistrations] = useState([]);
  const [openTournaments, setOpenTournaments] = useState([]);
  const [selectedOpenTId, setSelectedOpenTId] = useState("");
  const [loading, setLoading] = useState(true);
  const [messageText, setMessageText] = useState("");
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [hasSentChat, setHasSentChat] = useState(false);
  const [hasSentEmail, setHasSentEmail] = useState(false);
  const [showPlayersDrawer, setShowPlayersDrawer] = useState(false);

  useEffect(() => {
    const loadData = async () => {
      try {
        const regs = await Registration.filter({ tournament_id: tournament.id }).catch(() => []);
        
        // Fetch ALL users to map UID to BattleHub User ID (for finding teammates)
        const allUsers = await User.list().catch(()=>[]);
        const uidMap = new Map();
        allUsers.forEach(u => {
          if (u.game_uid) uidMap.set(String(u.game_uid), u.id);
          if (u.game_id) uidMap.set(String(u.game_id), u.id);
        });

        const uniqueRecipientsMap = new Map();
        const visualList = []; // Array of { id, ign, hasAccount }

        regs.forEach(reg => {
          // 1. Leader
          if (reg.team_leader_id) {
            uniqueRecipientsMap.set(String(reg.team_leader_id), { id: reg.team_leader_id, ign: reg.team_leader_ign || reg.ign || reg.team_name });
            visualList.push({ id: reg.team_leader_id, ign: reg.team_leader_ign || reg.ign || reg.team_name, hasAccount: true });
          } else if (reg.user_id && !uniqueRecipientsMap.has(String(reg.user_id))) {
            uniqueRecipientsMap.set(String(reg.user_id), { id: reg.user_id, ign: reg.ign || reg.team_name });
            visualList.push({ id: reg.user_id, ign: reg.ign || reg.team_name, hasAccount: true });
          }

          // 2. Team Members
          if (reg.team_members && Array.isArray(reg.team_members)) {
            reg.team_members.forEach(m => {
              // Avoid duplicating the leader
              if (m.isLeader || (reg.team_leader_uid && m.uid === reg.team_leader_uid)) return;
              
              if (m.uid) {
                const matchedUserId = uidMap.get(String(m.uid));
                if (matchedUserId) {
                  if (!uniqueRecipientsMap.has(String(matchedUserId))) {
                    uniqueRecipientsMap.set(String(matchedUserId), { id: matchedUserId, ign: m.ign || "Player" });
                    visualList.push({ id: matchedUserId, ign: m.ign || "Player", hasAccount: true });
                  }
                } else {
                  // Player does not have a BattleHub account, so they can only be shown in the visual list
                  visualList.push({ id: `temp-${m.uid}`, ign: m.ign || "Player", hasAccount: false });
                }
              }
            });
          }
        });

        // Store visual list in registrations for UI, but handleSend will use uniqueRecipientsMap
        setRegistrations(visualList);
        
        // Attach map to window temporarily or just rebuild it in handleSend? 
        // Better: let's save the valid recipients in a state
        // But since we want to modify least code, we can just use `registrations.filter(r => r.hasAccount)`
        
        if (currentUser?.id) {
          const allTourneys = await Tournament.list().catch(() => []);
          const allMyT = allTourneys.filter(t => String(t.organiser_id) === String(currentUser.id) || String(t.organizer_id) === String(currentUser.id) || String(t.created_by) === String(currentUser.id));
          const opens = allMyT.filter(t => t.status === "Registration Open" || t.status === "Upcoming" || t.status === "Live");
          setOpenTournaments(opens);
        }
      } catch (e) {
        console.error("Failed to load data:", e);
      } finally {
        setLoading(false);
      }
    };
    if (tournament) {
      loadData();
    }
  }, [tournament, currentUser?.id]);

  const handleSelectTemplate = (e) => {
    const tid = e.target.value;
    setSelectedOpenTId(tid);
    setHasSentChat(false);
    setHasSentEmail(false);
    
    if (tid && tid !== "custom") {
      const selectedT = openTournaments.find(t => t.id === tid);
      if (selectedT) {
        const date = selectedT.schedule_date ? new Date(selectedT.schedule_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Coming Soon';
        
        const msg = `🏆 EXCLUSIVE INVITATION: ${selectedT.title.toUpperCase()} 🏆\n\nHey Champion!\n\nYour squad\'s performance in our previous events caught our attention. We are thrilled to offer you an exclusive priority invite to our upcoming major tournament.\n\n🔥 TOURNAMENT HIGHLIGHTS:\n• Event Name: ${selectedT.title}\n• Format: ${selectedT.format || "Squad"}\n• Match Date: ${date}\n• Status: Registrations Open\n\nSlots are strictly limited and reserved on a first-come, first-served basis. Gather your squad and secure your position before the roster is locked!\n\n👇 Tap the link below to confirm your participation.`;
        setMessageText(msg);
      }
    } else {
      setMessageText("");
    }
  };

  const handleSend = async (type) => {
    if (!messageText.trim()) {
      toast.error("PLEASE ENTER A MESSAGE TO SEND.");
      return;
    }

    const validRecipients = registrations.filter(r => r.hasAccount);

    if (validRecipients.length === 0) {
      toast.error("NO PARTICIPANTS WITH BATTLEHUB ACCOUNTS FOUND.");
      return;
    }

    if (type === 'chat') setIsSendingChat(true);
    if (type === 'email') setIsSendingEmail(true);
    
    const toastTitle = type === 'email' ? 'SENDING AWS EMAILS...' : 'SENDING IN-APP CHATS...';
    const toastId = toast.loading(`${toastTitle} TO ${validRecipients.length} PLAYERS...`);
    let emailsSent = 0;
    let chatsSent = 0;

    try {
      const orgName = currentUser?.ign || currentUser?.full_name || "ORGANISER";
      
      const sendPromises = Promise.all(validRecipients.map(async (rec) => {
        const tasks = [];
        const inAppMsg = messageText.trim();
        const recId = rec.id;
        
        let tLink = (selectedOpenTId && selectedOpenTId !== "custom") 
          ? createPageUrl(`TournamentDetail?id=${selectedOpenTId}`) 
          : createPageUrl(`TournamentDetail?id=${tournament.id}`);
        tLink += "&action=register";

        if (type === 'chat') {
          // 1. Send as Push Notification
          tasks.push(
            Notification.create({
              recipient_id: recId,
              type: "Promotional",
              title: `🔔 ${orgName.toUpperCase()} INVITATION`,
              message: inAppMsg,
              link: tLink,
              priority: "High",
              dismissable: false,
              created_at: new Date().toISOString()
            }).catch(() => null)
          );

          // 3. (NEW) Send as WhatsApp-style Direct Chat
          tasks.push(
            (async () => {
              try {
                                                
                const sortedIds = [currentUser.id, recId].sort();
                const groupId = `direct_${sortedIds.join("_")}`;
                
                // Combine into a single WhatsApp-style bubble
                const tBanner = tournament.banner_url || tournament.image_url;
                await supabase.from('group_chat_messages').insert([{ id: crypto.randomUUID(),
                  group_id: groupId,
                  user_id: currentUser.id,
                  username: orgName,
                  user_ign: orgName,
                  avatar_url: currentUser.avatar_url || "",
                  message: inAppMsg,
                  message_type: "text",
                  is_deleted: false,
                  ...(tBanner ? { promotional_image: tBanner } : {}),
                  action_button: {
                    text: "REGISTER NOW",
                    link: `battlehub://app${tLink}`
                  },
                  created_at: new Date().toISOString()
                }]);

                // Update direct_chats registry
                const chatRef = doc(db, "direct_chats", groupId);
                await setDoc(chatRef, {
                  participants: [currentUser.id, recId],
                  [`unread_count_${recId}`]: increment(1),
                  last_message: inAppMsg.substring(0, 50) + "...",
                  last_message_timestamp: new Date().toISOString(),
                  last_sender_name: orgName,
                  hidden_from: [currentUser.id]
                }, { merge: true });
                
                chatsSent++;
              } catch (err) {
                console.error("Direct chat injection error:", err);
              }
            })()
          );
        }

        if (type === 'email') {
          tasks.push(
            (async () => {
              try {
                const u = await User.get(recId);
                if (u && u.email) {
                  await SendEmail({
                    to: u.email,
                    subject: `Priority Invite: New Tournament by ${orgName}`,
                    body: messageText,
                    html: `
                      <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; background-color: #09090b; border-radius: 12px; overflow: hidden; border: 1px solid #27272a;">
                        
                        <!-- Header -->
                        <div style="background: linear-gradient(90deg, #7e22ce 0%, #3b82f6 100%); padding: 30px 20px; text-align: center;">
                          <h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: 900; letter-spacing: 1px; text-transform: uppercase;">
                            ${orgName}
                          </h1>
                          <p style="color: #e2e8f0; margin: 10px 0 0 0; font-size: 14px; font-weight: 500; letter-spacing: 2px; text-transform: uppercase;">
                            Exclusive E-Sports Invitation
                          </p>
                        </div>

                        <!-- Body -->
                        <div style="padding: 30px 25px; background-color: #09090b;">
                          <div style="background-color: #18181b; border: 1px solid #3f3f46; border-radius: 8px; padding: 20px; margin-bottom: 25px;">
                            <p style="white-space: pre-wrap; font-size: 15px; color: #d4d4d8; line-height: 1.7; margin: 0;">${messageText}</p>
                          </div>

                          <!-- Call to Action -->
                          <div style="text-align: center; margin-top: 30px;">
                            <a href="https://battlehub.in${tLink}&action=register" style="display: inline-block; padding: 14px 35px; background: linear-gradient(90deg, #9333ea 0%, #4f46e5 100%); color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 700; font-size: 16px; letter-spacing: 0.5px; box-shadow: 0 4px 15px rgba(147, 51, 234, 0.3);">
                              CLAIM YOUR SLOT
                            </a>
                          </div>
                        </div>

                        <!-- Footer -->
                        <div style="padding: 20px; background-color: #111116; text-align: center; border-top: 1px solid #27272a;">
                          <p style="color: #71717a; font-size: 12px; margin: 0;">
                            Powered by BattleHub
                          </p>
                          <p style="color: #52525b; font-size: 11px; margin: 5px 0 0 0;">
                            You are receiving this because you participated in a past tournament organized by ${orgName}.
                          </p>
                        </div>
                      </div>
                    `
                  });
                  emailsSent++;
                }
              } catch (err) {
                // Ignore individual email failures
              }
            })()
          );
        }
        
        await Promise.all(tasks);
      }));

      await sendPromises;

      if (type === 'chat') {
        toast.success(`✅ IN-APP CHATS SENT TO ${chatsSent} PLAYERS!`, { id: toastId });
        setHasSentChat(true);
      } else {
        toast.success(`✅ ${emailsSent} EMAILS DELIVERED VIA AWS!`, { id: toastId });
        setHasSentEmail(true);
      }
      
    } catch (err) {
      console.error("Send message error:", err);
      toast.error("❌ ERROR SENDING MESSAGE. PLEASE TRY AGAIN.", { id: toastId });
    } finally {
      if (type === 'chat') setIsSendingChat(false);
      if (type === 'email') setIsSendingEmail(false);
    }
  };

  const [searchQuery, setSearchQuery] = useState("");

  const filteredRegistrations = registrations.filter(r => {
    const name = r.team_leader_ign || r.ign || r.team_name || "Unknown Player";
    return name.toLowerCase().includes(searchQuery.toLowerCase());
  });

  return createPortal(
    <div className="fixed inset-0 z-[99999] flex justify-end">
      {/* Backdrop */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />

      {/* Drawer */}
      <motion.div
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "spring", damping: 25, stiffness: 250 }}
        className="relative w-full sm:w-[450px] bg-[#0a0a0f] border-l border-white/10 h-full flex flex-col shadow-2xl"
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-white/[0.08] bg-[#111116] shrink-0">
          <div className="flex items-center gap-2 pb-4 border-b border-white/[0.08]">
            <div className="flex items-center gap-3">
              <button
                onClick={onClose}
                className="w-10 h-10 flex items-center justify-center rounded-xl bg-gray-800/50 hover:bg-gray-700/50 border border-white/5 text-gray-300 hover:text-white transition-all active:scale-95 shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center hidden sm:flex">
                <Users className="w-5 h-5 text-purple-400" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-black text-white flex items-center gap-2 tracking-wide">
                  RETARGET PLAYERS
                </h2>
                <p className="text-[11px] text-zinc-400 mt-0.5 max-w-sm truncate font-semibold">
                  {tournament.title.toUpperCase()}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 text-purple-400/50">
              <Loader2 className="w-8 h-8 animate-spin mb-4" />
              <p className="text-xs font-bold uppercase tracking-widest">LOADING TEAMS...</p>
            </div>
          ) : (
            <div className="space-y-6">
              
              {/* Template Selector (Mandatory Step 1) */}
              <div className="space-y-2">
                <Label className="text-zinc-300 text-xs font-black flex items-center gap-1.5 uppercase tracking-wider">
                  <Trophy className="w-3.5 h-3.5 text-purple-400" />
                  SELECT TOURNAMENT TO PROMOTE
                </Label>
                <select
                  value={selectedOpenTId}
                  onChange={handleSelectTemplate}
                  className="w-full bg-[#151515] border border-white/10 text-white text-sm font-bold rounded-lg p-3 focus:ring-1 focus:ring-purple-500 outline-none"
                >
                  <option value="" disabled>-- Choose a tournament (Required) --</option>
                  {openTournaments.length === 0 && (
                    <option value="" disabled>No Open/Upcoming tournaments found.</option>
                  )}
                  {openTournaments.map(t => (
                    <option key={t.id} value={t.id}>{t.title} ({t.mode || 'Squad'})</option>
                  ))}
                </select>
              </div>

              {/* Only show rest of form if an option is selected */}
              {selectedOpenTId !== "" && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }} 
                  animate={{ opacity: 1, y: 0 }} 
                  className="space-y-6 pt-2 border-t border-white/5"
                >
                  {/* Target Audience List */}
                  <div className="space-y-2">
                    <Label className="text-zinc-300 text-xs font-black flex items-center justify-between uppercase tracking-wider">
                      <span>TARGET AUDIENCE</span>
                      <CheckCircle2 className="w-4 h-4 text-green-500" />
                    </Label>
                    <div 
                      onClick={() => { if (registrations.length > 0) setShowPlayersDrawer(true); }}
                      className={`bg-black/40 border border-white/5 rounded-lg p-4 flex items-center justify-between transition-colors ${registrations.length > 0 ? "cursor-pointer hover:bg-white/[0.04]" : "opacity-50"}`}
                    >
                      <div className="flex flex-col">
                        <span className="text-sm font-black text-white">{registrations.length} {registrations.length === 1 ? "PARTICIPANT" : "PARTICIPANTS"}</span>
                        <span className="text-[10px] text-zinc-400 font-semibold uppercase">Will receive this message</span>
                      </div>
                      <Button 
                        size="sm" 
                        variant="outline" 
                        disabled={registrations.length === 0}
                        className="h-8 text-[11px] font-bold tracking-wider bg-purple-500/10 border-purple-500/20 text-purple-400 hover:bg-purple-500/20 hover:text-purple-300"
                      >
                        VIEW LIST
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-zinc-300 text-xs font-black flex items-center gap-1.5 uppercase tracking-wider">
                      MESSAGE CONTENT
                    </Label>
                    <Textarea
                      value={messageText}
                      onChange={() => {}}
                      placeholder="TYPE YOUR ANNOUNCEMENT HERE... (e.g. Prize money has been distributed! New Tournament is Open!)"
                      rows={8}
                      className="bg-[#151515] border-white/10 text-zinc-100 text-sm font-semibold resize-none focus-visible:ring-0 cursor-default opacity-80 rounded-lg placeholder:text-zinc-600 p-3"
                      readOnly
                    />
                  </div>

                  {/* Action Buttons */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    <Button
                      onClick={() => handleSend('chat')}
                      disabled={isSendingChat || isSendingEmail || registrations.length === 0 || !messageText.trim() || hasSentChat}
                      className={`w-full flex font-black h-12 rounded-xl transition-all uppercase text-[11px] ${hasSentChat ? 'bg-green-600 hover:bg-green-600 text-white shadow-green-900/20 shadow-lg' : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-900/20 shadow-lg'}`}
                    >
                      {isSendingChat ? (
                        <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                      ) : hasSentChat ? (
                        <CheckCircle2 className="w-4 h-4 mr-1.5" />
                      ) : (
                        <MessageSquare className="w-4 h-4 mr-1.5" />
                      )}
                      {hasSentChat ? 'CHAT SENT!' : 'IN-APP CHAT'}
                    </Button>

                    <Button
                      onClick={() => handleSend('email')}
                      disabled={isSendingEmail || registrations.length === 0 || !messageText.trim() || hasSentEmail}
                      className={`w-full flex font-black h-12 rounded-xl transition-all uppercase text-[11px] ${hasSentEmail ? 'bg-green-600 hover:bg-green-600 text-white shadow-green-900/20 shadow-lg' : 'bg-pink-600 hover:bg-pink-500 text-white shadow-pink-900/20 shadow-lg'}`}
                    >
                      {isSendingEmail ? (
                        <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                      ) : hasSentEmail ? (
                        <CheckCircle2 className="w-4 h-4 mr-1.5" />
                      ) : (
                        <Mail className="w-4 h-4 mr-1.5" />
                      )}
                      {hasSentEmail ? 'EMAIL SENT!' : 'AWS EMAIL'}
                    </Button>
                  </div>
                </motion.div>
              )}


            </div>
          )}
        </div>
      </motion.div>

      {/* Secondary Drawer: Player List */}
      <AnimatePresence>
        {showPlayersDrawer && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowPlayersDrawer(false)}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm z-[100001]"
            />
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 250 }}
              className="absolute top-0 right-0 w-full sm:w-[350px] bg-[#0a0a0f] border-l border-white/10 h-full flex flex-col shadow-2xl z-[100002]"
            >
              <div className="p-4 sm:p-5 border-b border-white/[0.08] bg-[#111116] shrink-0 flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-black text-white uppercase flex items-center gap-2">
                    <Users className="w-4 h-4 text-purple-400" />
                    {registrations.length} PARTICIPANTS
                  </h2>
                  <button
                    onClick={() => setShowPlayersDrawer(false)}
                    className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search participant..."
                    className="w-full bg-black/40 border border-white/10 rounded-lg pl-9 pr-4 py-2.5 text-xs font-semibold text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-purple-500/50"
                  />
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-1.5 custom-scrollbar bg-black/20">
                {filteredRegistrations.length === 0 ? (
                  <p className="text-xs text-zinc-500 italic p-4 text-center">No players found matching "{searchQuery}"</p>
                ) : (
                  filteredRegistrations.map(r => (
                    <div key={r.id} className="text-xs font-semibold text-zinc-300 flex items-center gap-2 bg-white/[0.03] p-2.5 rounded-lg border border-white/5">
                      <div className="w-2 h-2 rounded-full bg-purple-500/50"></div>
                      {r.team_leader_ign || r.ign || r.team_name || "Unknown Player"}
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>,
    document.body
  );
}
