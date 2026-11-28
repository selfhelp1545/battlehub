import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { DirectMessage } from '@/api/entities';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ArrowLeft, Send, CheckCheck } from 'lucide-react';
import { format } from 'date-fns';
import SharedReelCard from '@/components/chat/SharedReelCard';

export default function ChatWindow({ user, recipient, onBack }) {
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const scrollRef = useRef(null);

  const loadMessages = async () => {
    const cacheKey = `bh_chat_${Math.min(user.id.charCodeAt(0), recipient.id.charCodeAt(0))}_${user.id}_${recipient.id}`;
    
    // Load from cache first for instant UI
    if (messages.length === 0) {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        try {
          const parsed = JSON.parse(cached);
          if (parsed.length > 0) {
            setMessages(parsed);
            setLoading(false);
          }
        } catch(e) {}
      }
    }

    try {
      // Basic poll since we removed real-time presence/sockets for now
      // A full implementation would use Firebase onSnapshot for real-time
      const [sent, received] = await Promise.all([
        DirectMessage.filter({ sender_id: user.id }),
        DirectMessage.filter({ sender_id: recipient.id })
      ]);
      const allMsgs = [
        ...sent.filter(m => m.recipient_id === recipient.id), 
        ...received.filter(m => m.recipient_id === user.id)
      ].sort((a, b) => new Date(a.created_at || a.created_date) - new Date(b.created_at || b.created_date));
      
      setMessages(allMsgs);
      localStorage.setItem(cacheKey, JSON.stringify(allMsgs));
    } catch(e) { console.error(e); }
    setLoading(false);
  };

  useEffect(() => {
    loadMessages();
    const onFocus = () => { if (typeof document !== 'undefined' && !document.hidden) loadMessages(); };
    if (typeof window !== 'undefined') window.addEventListener('focus', onFocus);
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadMessages();
    }, 15000);
    return () => clearInterval(interval);
  }, [user.id, recipient.id]);

  useLayoutEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!newMessage.trim()) return;
    
    const msgData = {
      sender_id: user.id,
      recipient_id: recipient.id,
      message: newMessage,
      type: 'text',
      read: false,
      created_at: new Date().toISOString()
    };
    
    // Optimistic UI update
    setMessages(prev => [...prev, { id: 'temp_' + Date.now(), ...msgData }]);
    setNewMessage('');
    
    try {
      await DirectMessage.create(msgData);
      loadMessages(); // Refresh actual ids
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="flex flex-col h-[70vh] bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 p-4 bg-gray-950 border-b border-gray-800">
        <Button variant="ghost" size="icon" onClick={onBack} className="text-gray-400 hover:text-white">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <Avatar className="w-10 h-10">
          <AvatarImage src={recipient.avatar_url} />
          <AvatarFallback>{recipient.ign?.[0]}</AvatarFallback>
        </Avatar>
        <div>
          <h3 className="font-bold text-white">{recipient.ign}</h3>
          <p className="text-xs text-gray-400">{recipient.activity_status || 'Offline'}</p>
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto chat-custom-scroll p-4 space-y-4">
        {loading && messages.length === 0 ? (
          <div className="text-center text-gray-500 py-10">Loading messages...</div>
        ) : messages.length === 0 ? (
          <div className="text-center text-gray-500 py-10">Start the conversation!</div>
        ) : (
          messages.map(msg => {
            const isMe = msg.sender_id === user.id;
            
            // Safe fallback for message content
            const rawMessage = msg.message || msg.text || '';
            
            // Check for Reel Share Link
            const isReelShare = rawMessage.includes('/media?postId=');
            let textContent = rawMessage;
            let reelPostId = null;
            
            if (isReelShare) {
              const match = rawMessage.match(/postId=([^&\s]+)/);
              if (match) {
                reelPostId = match[1];
                textContent = rawMessage.replace(/https?:\/\/[^\s]+/, '').trim();
                if (!textContent) textContent = "Sent a reel";
              }
            }

            return (
              <div key={msg.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'} mb-1.5`}>
                <div className={`max-w-[80%] sm:max-w-[75%] rounded-2xl px-3.5 py-2 ${isMe ? 'bg-gradient-to-br from-[#9a3412] to-[#c2410c] text-white rounded-br-sm shadow-md shadow-orange-950/20' : 'bg-[#181920] text-gray-100 border border-white/[0.07] rounded-bl-sm shadow-sm shadow-black/50'}`}>
                  <div className="flex flex-wrap items-baseline justify-end gap-x-2.5 gap-y-0.5">
                    <p className="text-[13.5px] leading-snug whitespace-pre-wrap">{textContent}</p>
                    <span className={`inline-flex items-center gap-1 text-[10.5px] font-medium shrink-0 ml-auto self-end select-none ${isMe ? 'text-white/80' : 'text-zinc-400'}`}>
                      {msg.created_at || msg.created_date ? format(new Date(msg.created_at || msg.created_date), 'h:mm a').toLowerCase() : 'now'}
                      {isMe && <CheckCheck className="w-3.5 h-3.5 text-white/95 shrink-0" />}
                    </span>
                  </div>
                  
                  {reelPostId && (
                    <SharedReelCard postId={reelPostId} />
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Input */}
      <div className="p-4 bg-gray-950 border-t border-gray-800">
        <form onSubmit={handleSend} className="flex gap-2">
          <Input 
            value={newMessage}
            onChange={e => setNewMessage(e.target.value)}
            placeholder={`Message @${recipient.ign}...`}
            className="flex-1 bg-gray-900 border-gray-800 text-white"
          />
          <Button type="submit" disabled={!newMessage.trim()} className="bg-purple-600 hover:bg-purple-700">
            <Send className="w-4 h-4" />
          </Button>
        </form>
      </div>
    </div>
  );
}
