import React, { useRef, useState, useEffect, useCallback } from 'react';
import { db } from '@/lib/supabaseAdapter';
import { doc, onSnapshot, setDoc } from '@/lib/supabaseAdapter';
import { supabase } from '@/lib/supabaseClient';
import html2canvas from 'html2canvas';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  PenTool, MousePointer2, Minus, ArrowRight, Circle, Square, Eraser, 
  Undo2, Redo2, Trash2, Download, Save, Map, Users, ChevronDown, AlignLeft,
  Target, Send, X, MoreVertical, Palette, Flag, Maximize,
  Type, ListOrdered, Highlighter, Ruler, Eye, Radio, Upload, Plus
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import StrategyCanvas from './StrategyCanvas';
import StrategyObjects, { OBJECT_ICONS } from './StrategyObjects';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { uploadFileToAWS } from '@/utils/awsStorage';
import { GroupChatMessage } from "@/api/entities";
import { TransformWrapper, TransformComponent } from "react-zoom-pan-pinch";
import { Hand } from 'lucide-react';

import { collection, query, orderBy } from '@/lib/supabaseAdapter';
import { useRegisterBackHandler } from '@/lib/backNavigation';

const PHASES = ['PRE-MATCH', 'EARLY GAME', 'MID GAME', 'END GAME'];

const COLORS = [
  { id: 'black', hex: '#0f172a' },
  { id: 'red', hex: '#ef4444' },
  { id: 'blue', hex: '#2563eb' },
  { id: 'green', hex: '#16a34a' },
  { id: 'purple', hex: '#9333ea' },
  { id: 'orange', hex: '#ea580c' },
  { id: 'yellow', hex: '#ca8a04' },
];

const TOOLS = [
  { id: 'pan', icon: Hand, label: 'Pan / Move' },
  { id: 'pen', icon: PenTool, label: 'Free Draw' },
  { id: 'highlight', icon: Highlighter, label: 'Highlighter' },
  { id: 'arrow', icon: ArrowRight, label: 'Arrow' },
  { id: 'line', icon: Minus, label: 'Line' },
  { id: 'rect', icon: Square, label: 'Rectangle' },
  { id: 'circle', icon: Circle, label: 'Circle' },
  { id: 'text', icon: Type, label: 'Text Tool' },
  { id: 'number', icon: ListOrdered, label: 'Numbered Steps' },
  { id: 'ruler', icon: Ruler, label: 'Distance Ruler' },
  { id: 'ping', icon: Radio, label: 'Live Ping' },
  { id: 'eraser', icon: Eraser, label: 'Eraser' }
];

const DEFAULT_PHASE_DATA = { drawings: [], markers: [], objects: [], notes: '' };

export default function StrategyMap({ partyId, user, partyMembers = [] }) {
  const exportRef = useRef(null);
  
  // Local UI State
  const [activePhase, setActivePhase] = useState('PRE-MATCH');
  const [selectedMap, setSelectedMap] = useState('whiteboard');
  const [uploadingMap, setUploadingMap] = useState(false);
  const fileInputRef = useRef(null);
  const [mapLoading, setMapLoading] = useState(false);
  const [tool, setTool] = useState('pan');
  const [color, setColor] = useState('#ef4444');
  const [showMapSelect, setShowMapSelect] = useState(false);
  const [showSquadMenu, setShowSquadMenu] = useState(false);
  const [minScale, setMinScale] = useState(0.1);
  const [showObjectsMenu, setShowObjectsMenu] = useState(false);
  const hasShownTipRef = useRef(false);

  useRegisterBackHandler(Boolean(showMapSelect), () => setShowMapSelect(false));
  useRegisterBackHandler(Boolean(showSquadMenu), () => setShowSquadMenu(false));
  useRegisterBackHandler(Boolean(showObjectsMenu), () => setShowObjectsMenu(false));

  useEffect(() => {
    if (selectedMap && selectedMap !== 'whiteboard') {
      setMapLoading(true);
    } else {
      setMapLoading(false);
    }
  }, [selectedMap]);
  
  const showDoubleTapTip = () => {
    if (!hasShownTipRef.current && window.innerWidth < 640) {
      toast('Tip: Double-tap any object to delete it!', {
        icon: '💡',
        style: {
          borderRadius: '10px',
          background: '#1a1a24',
          color: '#fff',
          border: '1px solid rgba(255,255,255,0.1)'
        },
        duration: 4000
      });
      hasShownTipRef.current = true;
    }
  };

  const [objMenuPos, setObjMenuPos] = useState({ left: 0, top: 0 });

  const handleObjClick = (e) => {
    if (!showObjectsMenu) {
      const rect = e.currentTarget.getBoundingClientRect();
      let left = rect.left;
      const menuWidth = 256; // w-64 is 256px
      if (left + menuWidth > window.innerWidth - 16) {
        left = window.innerWidth - menuWidth - 16;
      }
      setObjMenuPos({ left: left, top: rect.bottom + 8 });
    }
    setShowObjectsMenu(!showObjectsMenu);
    setShowSquadMenu(false);
  };
  const [hoveredTooltip, setHoveredTooltip] = useState(null);
  const [zoomScale, setZoomScale] = useState(1);
  const [isShared, setIsShared] = useState(false);
  const transformComponentRef = useRef(null);
  
  // Undo/Redo History (Local)
  const [history, setHistory] = useState([]);
  const [historyStep, setHistoryStep] = useState(-1);

  // Active Colors mapped to party members
  const activeMembersColors = partyMembers.length > 0 
    ? partyMembers.map((m, i) => ({ ...COLORS[i % COLORS.length], member: m }))
    : [{ ...COLORS[0], member: user || { ign: 'You' } }];

  // Set default color based on user position
  useEffect(() => {
    if (user && partyMembers.length > 0) {
      const myIndex = partyMembers.findIndex(m => m.id === user?.id);
      if (myIndex !== -1) {
        setColor(COLORS[myIndex % COLORS.length].hex);
      }
    }
  }, [user, partyMembers]);

  // Synced State
  const [strategyData, setStrategyData] = useState({
    mapId: 'whiteboard',
    customMapUrl: '',
    customMaps: [],
    currentPhase: 'PRE-MATCH',
    phases: {
      'PRE-MATCH': { ...DEFAULT_PHASE_DATA },
      'EARLY GAME': { ...DEFAULT_PHASE_DATA },
      'MID GAME': { ...DEFAULT_PHASE_DATA },
      'END GAME': { ...DEFAULT_PHASE_DATA },
    }
  });

  const channelRef = useRef(null);

  // Load & Hydrate strategy data from Supabase Realtime / Firestore / LocalStorage
  useEffect(() => {
    if (!partyId) return;

    // 1. Instant local hydration
    try {
      const cached = localStorage.getItem(`bh_strategy_${partyId}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.phases) {
          setStrategyData(parsed);
          if (parsed.mapId) setSelectedMap(parsed.mapId);
          if (parsed.currentPhase) setActivePhase(parsed.currentPhase);
        }
      }
    } catch (e) {}

    // 2. Persistent Firestore listener
    const unsub = onSnapshot(doc(db, 'party_drawings', partyId), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data.phases) {
          setStrategyData(data);
          if (data.mapId) setSelectedMap(data.mapId);
          if (data.currentPhase) setActivePhase(data.currentPhase);
          try {
            localStorage.setItem(`bh_strategy_${partyId}`, JSON.stringify(data));
          } catch (e) {}
        }
      }
    }, (err) => {
      console.warn("Firestore strategy read warning:", err);
    });

    // 3. Supabase Realtime Broadcast Channel (<30ms instant sync across party squad)
    const channel = supabase.channel(`party_strategy_${partyId}`, {
      config: { broadcast: { self: false } }
    });
    channelRef.current = channel;

    channel
      .on('broadcast', { event: 'strategy_sync' }, ({ payload }) => {
        if (!payload || payload.senderId === user?.id) return;
        if (payload.strategyData) {
          setStrategyData(payload.strategyData);
          if (payload.strategyData.mapId) setSelectedMap(payload.strategyData.mapId);
          if (payload.strategyData.currentPhase) setActivePhase(payload.strategyData.currentPhase);
          try {
            localStorage.setItem(`bh_strategy_${partyId}`, JSON.stringify(payload.strategyData));
          } catch (e) {}
        }
      })
      .on('broadcast', { event: 'strategy_ping' }, ({ payload }) => {
        if (!payload || payload.senderId === user?.id) return;
        const pingLine = {
          id: `ping_${Date.now()}_${Math.random()}`,
          userId: payload.senderId,
          tool: 'ping',
          color: payload.color || '#ef4444',
          points: [payload.pos],
          timestamp: Date.now()
        };
        setStrategyData(prev => {
          const curPhase = prev.currentPhase || activePhase;
          const prevDrawings = prev.phases?.[curPhase]?.drawings || [];
          return {
            ...prev,
            phases: {
              ...prev.phases,
              [curPhase]: {
                ...prev.phases[curPhase],
                drawings: [...prevDrawings, pingLine]
              }
            }
          };
        });
      })
      .subscribe();

    return () => {
      unsub();
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [partyId, user?.id, activePhase]);

  // Real-time broadcast and persistent synchronization
  const broadcastSync = useCallback((newData) => {
    // 1. Instant WebSocket broadcast to squad (<30ms)
    if (channelRef.current) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'strategy_sync',
        payload: {
          senderId: user?.id,
          strategyData: newData,
          timestamp: Date.now()
        }
      }).catch(() => {});
    }

    // 2. Local cache
    try {
      if (partyId) {
        localStorage.setItem(`bh_strategy_${partyId}`, JSON.stringify(newData));
      }
    } catch (e) {}

    // 3. Persistent Firestore sync
    if (partyId) {
      setDoc(doc(db, 'party_drawings', partyId), newData, { merge: true }).catch(err => {
        console.warn("Strategy Firestore sync warning:", err);
      });
    }
  }, [partyId, user?.id]);

  const handleLivePing = useCallback((pos, pingColor) => {
    if (channelRef.current) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'strategy_ping',
        payload: {
          senderId: user?.id,
          pos,
          color: pingColor
        }
      }).catch(() => {});
    }
  }, [user?.id]);

  const updateMultipleActivePhaseData = (updates) => {
    const newData = {
      ...strategyData,
      phases: {
        ...strategyData.phases,
        [activePhase]: {
          ...strategyData.phases[activePhase],
          ...updates
        }
      }
    };
    if (updates.drawings) {
      const newHistory = history.slice(0, historyStep + 1);
      newHistory.push(updates.drawings);
      setHistory(newHistory);
      setHistoryStep(newHistory.length - 1);
    }
    setStrategyData(newData);
    broadcastSync(newData);
  };

  // Local state updaters that trigger sync
  const updateActivePhaseData = (key, value) => {
    updateMultipleActivePhaseData({ [key]: value });
  };

  const handleLinesChange = (newLines) => {
    updateActivePhaseData('drawings', newLines);
  };

  const handleNotesChange = (e) => {
    updateActivePhaseData('notes', e.target.value);
  };

  const handlePhaseChange = (phase) => {
    setActivePhase(phase);
    const newData = { ...strategyData, currentPhase: phase };
    setStrategyData(newData);
    broadcastSync(newData);
    
    // Reset history for new phase
    setHistory([]);
    setHistoryStep(-1);
  };

  const handleMapChange = (mapId) => {
    setSelectedMap(mapId);
    setShowMapSelect(false);
    const newData = { ...strategyData, mapId };
    setStrategyData(newData);
    broadcastSync(newData);
  };

  const handleCustomMapUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Please upload an image file (PNG, JPG, WebP)');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      toast.error('Image must be under 15MB');
      return;
    }

    setUploadingMap(true);
    const toastId = toast.loading('Uploading tactical map...');
    try {
      const file_url = await uploadFileToAWS(file);
      const customMapId = `custom_${Date.now()}`;
      const newCustomMap = {
        id: customMapId,
        name: file.name.replace(/\.[^/.]+$/, "").substring(0, 24) || 'Custom Map',
        url: file_url,
        uploadedBy: user?.ign || user?.username || 'You',
        created_date: new Date().toISOString()
      };

      const existingCustomMaps = strategyData.customMaps || [];
      const updatedCustomMaps = [newCustomMap, ...existingCustomMaps.filter(m => m.id !== customMapId)];

      const newData = {
        ...strategyData,
        mapId: customMapId,
        customMapUrl: file_url,
        customMaps: updatedCustomMaps
      };

      setStrategyData(newData);
      setSelectedMap(customMapId);
      broadcastSync(newData);
      toast.success('Custom map uploaded and active!', { id: toastId });
    } catch (err) {
      console.error('Failed to upload custom map:', err);
      toast.error('Failed to upload custom map', { id: toastId });
    } finally {
      setUploadingMap(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleDeleteCustomMap = (e, customMapId) => {
    e.stopPropagation();
    const existingCustomMaps = strategyData.customMaps || [];
    const updatedCustomMaps = existingCustomMaps.filter(m => m.id !== customMapId);
    const nextMapId = selectedMap === customMapId ? 'whiteboard' : selectedMap;
    const newData = {
      ...strategyData,
      mapId: nextMapId,
      customMaps: updatedCustomMaps
    };
    setStrategyData(newData);
    setSelectedMap(nextMapId);
    broadcastSync(newData);
    toast.success('Custom map removed');
  };

  // Undo / Redo
  const handleUndo = () => {
    if (historyStep > 0) {
      const newStep = historyStep - 1;
      setHistoryStep(newStep);
      const restored = history[newStep];
      
      const newData = {
        ...strategyData,
        phases: {
          ...strategyData.phases,
          [activePhase]: {
             ...strategyData.phases[activePhase],
             drawings: restored
          }
        }
      };
      setStrategyData(newData);
      broadcastSync(newData);
    } else if (historyStep === 0) {
      setHistoryStep(-1);
      const newData = {
        ...strategyData,
        phases: {
          ...strategyData.phases,
          [activePhase]: { ...strategyData.phases[activePhase], drawings: [] }
        }
      };
      setStrategyData(newData);
      broadcastSync(newData);
    }
  };

  const handleRedo = () => {
    if (historyStep < history.length - 1) {
      const newStep = historyStep + 1;
      setHistoryStep(newStep);
      const restored = history[newStep];
      
      const newData = {
        ...strategyData,
        phases: {
          ...strategyData.phases,
          [activePhase]: { ...strategyData.phases[activePhase], drawings: restored }
        }
      };
      setStrategyData(newData);
      broadcastSync(newData);
    }
  };

  const handleClear = () => {
    if (!window.confirm('Are you sure you want to clear your drawings and objects from this board?')) return;

    const currentDrawings = strategyData.phases[activePhase]?.drawings || [];
    const currentObjects = strategyData.phases[activePhase]?.objects || [];
    
    // Only remove drawings and objects created by the current user
    const filteredDrawings = currentDrawings.filter(d => d.userId !== user?.id);
    const filteredObjects = currentObjects.filter(o => o.userId !== user?.id);

    updateMultipleActivePhaseData({
      drawings: filteredDrawings,
      objects: filteredObjects
    });
  };

  // Object & Marker Management
  const getViewportCenter = () => {
    if (!transformComponentRef.current || !exportRef.current) return { x: 100, y: 100 };
    const wrapper = exportRef.current.parentElement?.parentElement;
    if (!wrapper) return { x: 100, y: 100 };
    
    const { scale, positionX, positionY } = transformComponentRef.current.state;
    const centerX = wrapper.clientWidth / 2;
    const centerY = wrapper.clientHeight / 2;
    
    return {
      x: (centerX - positionX) / scale,
      y: (centerY - positionY) / scale
    };
  };

  const handleAddObject = (type) => {
    const center = getViewportCenter();
    const newObj = {
      id: Date.now().toString(),
      userId: user?.id,
      type,
      x: center.x,
      y: center.y
    };
    const currentObjects = strategyData.phases[activePhase]?.objects || [];
    updateActivePhaseData('objects', [...currentObjects, newObj]);
    showDoubleTapTip();
  };

  const handleAddNumber = (pos, objColor) => {
    const currentObjects = strategyData.phases[activePhase]?.objects || [];
    const numberObjs = currentObjects.filter(o => o.type === 'number');
    const newNumber = numberObjs.length + 1;
    const newObj = {
      id: Date.now().toString(),
      userId: user?.id,
      type: 'number',
      numberValue: newNumber,
      color: objColor,
      x: pos.x,
      y: pos.y
    };
    updateActivePhaseData('objects', [...currentObjects, newObj]);
    showDoubleTapTip();
  };

  const handleAddText = (pos, text, objColor) => {
    const currentObjects = strategyData.phases[activePhase]?.objects || [];
    const newObj = {
      id: Date.now().toString(),
      userId: user?.id,
      type: 'text',
      textValue: text,
      color: objColor,
      x: pos.x,
      y: pos.y
    };
    updateActivePhaseData('objects', [...currentObjects, newObj]);
    showDoubleTapTip();
  };

  const handleAddFlagDirectly = () => {
    let myColorObj = activeMembersColors.find(c => c.member.id === user?.id);
    if (!myColorObj && activeMembersColors.length > 0) {
      myColorObj = activeMembersColors[0];
    }
    if (myColorObj) {
      handleAddMarker(myColorObj.member, myColorObj);
    } else {
      toast.error("No party members available to flag");
    }
  };

  const handleAddMarker = (member, squadColor) => {
    const center = getViewportCenter();
    const newMarker = {
      id: `marker_${member.id}_${Date.now()}`,
      name: member.ign,
      label: 'P' + ((strategyData.phases[activePhase]?.markers?.length || 0) + 1),
      color: squadColor.hex,
      role: 'Player',
      x: center.x,
      y: center.y
    };
    const currentMarkers = strategyData.phases[activePhase]?.markers || [];
    updateActivePhaseData('markers', [...currentMarkers, newMarker]);
  };

  const updateObjectPos = (id, newPos) => {
    const currentObjs = strategyData.phases[activePhase]?.objects || [];
    const updated = currentObjs.map(obj => obj.id === id ? { ...obj, ...newPos } : obj);
    updateActivePhaseData('objects', updated);
  };

  const updateMarkerPos = (id, newPos) => {
    const currentMarkers = strategyData.phases[activePhase]?.markers || [];
    const updated = currentMarkers.map(m => m.id === id ? { ...m, ...newPos } : m);
    updateActivePhaseData('markers', updated);
  };

  const removeObject = (id) => {
    const currentObjs = strategyData.phases[activePhase]?.objects || [];
    const updated = currentObjs.filter(obj => obj.id !== id);
    updateActivePhaseData('objects', updated);
  };

  const removeMarker = (id) => {
    const currentMarkers = strategyData.phases[activePhase]?.markers || [];
    const updated = currentMarkers.filter(m => m.id !== id);
    updateActivePhaseData('markers', updated);
  };

  // Export & Share to Chat
  const handleShareToChat = async () => {
    if (!exportRef.current) return;
    if (!partyId) {
      toast.error("No party active to share this plan.");
      return;
    }
    
    const toastId = toast.loading('Capturing plan and sending to chat...');
    try {
      const watermark = exportRef.current.querySelector('[data-export-watermark]');
      if (watermark) watermark.style.opacity = '0.5';

      const canvas = await html2canvas(exportRef.current, {
        useCORS: true,
        allowTaint: true,
        backgroundColor: isWhiteboard ? '#ffffff' : '#12121a'
      });

      if (watermark) watermark.style.opacity = '0';

      toast.loading('Optimizing image...', { id: toastId });
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
      const file = new File([blob], `tactical_plan_${Date.now()}.jpg`, { type: 'image/jpeg' });

      toast.loading('Uploading to cloud...', { id: toastId });
      const file_url = await uploadFileToAWS(file);

      toast.loading('Sending to party chat...', { id: toastId });
      await GroupChatMessage.create({
        group_id: partyId,
        user_id: user?.id || 'unknown',
        username: user?.full_name || 'Player',
        user_ign: user?.ign || user?.username || 'Player',
        avatar_url: user?.avatar_url || '',
        message: file_url,
        message_type: 'image',
        created_at: new Date().toISOString(),
        is_deleted: false,
        is_pinned: false,
        is_read: false,
        reactions: { likes: [], hearts: [], laughs: [], fire: [], claps: [] }
      });

      toast.success('Strategy Plan shared to chat!', { id: toastId });
      setIsShared(true);
      setTimeout(() => setIsShared(false), 3000);
    } catch (err) {
      console.error(err);
      toast.error('Failed to share plan to chat', { id: toastId });
    }
  };

  const allCustomMaps = strategyData?.customMaps || [];
  const currentCustomMap = allCustomMaps.find(m => m.id === selectedMap);
  const currentMapUrl = currentCustomMap?.url || null;
  const isWhiteboard = selectedMap === 'whiteboard' || !currentMapUrl;

  // Auto-fit whiteboard on mount / change
  useEffect(() => {
    if (isWhiteboard) {
      setMapLoading(false);
      const updateFit = () => {
        const wrapper = document.querySelector('.react-transform-wrapper');
        if (wrapper && wrapper.offsetWidth > 0) {
          const scaleX = wrapper.offsetWidth / 850;
          const scaleY = wrapper.offsetHeight / 850;
          const fitScale = Math.min(scaleX, scaleY);
          if (fitScale > 0) {
            setMinScale(fitScale);
            if (transformComponentRef.current) {
              transformComponentRef.current.centerView(fitScale, 150);
            }
          }
        }
      };
      updateFit();
      const timer = setTimeout(updateFit, 200);
      return () => clearTimeout(timer);
    }
  }, [isWhiteboard]);

  const currentPhaseData = strategyData.phases[activePhase] || DEFAULT_PHASE_DATA;
  const currentDrawings = currentPhaseData.drawings || [];
  const currentObjects = currentPhaseData.objects || [];
  const currentMarkers = currentPhaseData.markers || [];

  return (
    <div className="flex flex-col h-full bg-black font-sans overflow-hidden relative">
      {/* TOP BAR */}
      <div className="flex items-center px-4 py-2 bg-black border-b border-white/10 z-40 shrink-0 shadow-md gap-1 sm:gap-2 overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        
        {/* Shape Tools */}
        <div className="flex items-center gap-1 shrink-0">
          {TOOLS.filter(t => ['line', 'rect', 'circle'].includes(t.id)).map(t => (
            <button
              key={t.id}
              onClick={() => setTool(t.id)}
              className={`p-1.5 sm:p-2 flex justify-center items-center rounded-lg transition-all ${tool === t.id ? 'bg-[#F35F03]/20 text-[#F35F03] border border-[#F35F03]/40 shadow-[0_0_10px_rgba(243,95,3,0.2)]' : 'text-zinc-400 hover:text-white hover:bg-white/5'}`}
              title={t.label}
            >
              <t.icon className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          ))}
          <div className="w-px h-6 bg-white/10 mx-1 shrink-0" />
          <button 
            onClick={handleAddFlagDirectly}
            className="p-1.5 sm:p-2 flex justify-center items-center rounded-lg transition-all text-zinc-400 hover:text-white hover:bg-white/5"
            title="Add Player Flag"
          >
            <Flag className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        {/* Divider */}
        <div className="w-px h-6 bg-white/10 mx-1 shrink-0" />

        {/* Right Side Tools */}
        <div className="flex items-center gap-1 shrink-0">
          
          {/* Tactical Objects Menu */}
          <div className="relative">
            <button 
              onClick={handleObjClick}
              className={`flex items-center gap-2 px-2 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-black uppercase tracking-wider transition-all ${showObjectsMenu ? 'bg-[#F35F03]/20 text-[#F35F03] border border-[#F35F03]/40' : 'text-zinc-400 hover:text-white hover:bg-white/10'}`}
            >
              <Target className={`w-4 h-4 ${showObjectsMenu ? 'text-[#F35F03]' : 'text-[#F35F03]/80'}`} />
              <span className="hidden sm:inline">Objects</span>
              <span className="sm:hidden">Obj</span>
            </button>
          </div>

          <div className="w-px h-6 bg-white/10 mx-1 shrink-0" />

          {/* Zoom Toggle */}
          <button
            onClick={() => {
               if (!transformComponentRef.current || !exportRef.current) return;
               const wrapper = exportRef.current.parentElement?.parentElement;
               const content = exportRef.current;
               if (!wrapper || !content) return;
               
               const scaleContain = Math.min(wrapper.clientWidth / content.offsetWidth, wrapper.clientHeight / content.offsetHeight);
               const scaleCover = Math.max(wrapper.clientWidth / content.offsetWidth, wrapper.clientHeight / content.offsetHeight);
               
               const currentScale = transformComponentRef.current.state.scale;
               const isCover = Math.abs(currentScale - scaleCover) < 0.05;
               
               if (isCover) {
                  transformComponentRef.current.centerView(scaleContain, 300, "easeOut");
               } else {
                  transformComponentRef.current.centerView(scaleCover, 300, "easeOut");
               }
            }}
            className="p-1.5 sm:p-2 flex justify-center items-center rounded-lg transition-all text-gray-400 hover:text-white hover:bg-white/10"
            title="Toggle Zoom"
          >
            <Maximize className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>

          <div className="w-px h-6 bg-white/10 mx-1 shrink-0" />

          {/* Actions */}
          <button onClick={handleUndo} disabled={historyStep <= -1} className="p-1.5 sm:p-2 flex justify-center items-center rounded-lg text-gray-400 hover:text-white hover:bg-white/10 disabled:opacity-30 transition-all" title="Undo">
            <Undo2 className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
          <button onClick={handleRedo} disabled={historyStep >= history.length - 1} className="p-1.5 sm:p-2 flex justify-center items-center rounded-lg text-gray-400 hover:text-white hover:bg-white/10 disabled:opacity-30 transition-all" title="Redo">
            <Redo2 className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
          <button onClick={handleClear} className="p-1.5 sm:p-2 flex justify-center items-center rounded-lg text-red-500/70 hover:text-red-500 hover:bg-red-500/10 transition-all" title="Clear All">
            <Trash2 className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>

          <div className="w-px h-6 bg-white/10 mx-1 shrink-0" />

          {/* Actions Menu Trigger */}
          <button 
            onClick={() => setShowMapSelect(true)}
            className="p-1.5 sm:p-2 flex justify-center items-center rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-all"
            title="More Options"
          >
            <MoreVertical className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        {/* Right Side Drawer (Slider) */}
        <AnimatePresence>
          {showMapSelect && (
            <>
              {/* Backdrop */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/60 z-[100]"
                onClick={() => setShowMapSelect(false)}
              />
              
              {/* Drawer */}
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                className="fixed top-0 right-0 bottom-0 w-[85%] sm:w-[400px] h-full max-h-[100dvh] bg-black border-l border-white/10 shadow-2xl z-[101] flex flex-col overflow-hidden"
              >
                {/* Header */}
                <div className="flex items-center justify-between p-4 border-b border-white/10 shrink-0 bg-zinc-950">
                  <h3 className="text-lg font-black text-white uppercase tracking-wider">Options</h3>
                  <button onClick={() => setShowMapSelect(false)} className="p-2 bg-white/5 hover:bg-white/10 rounded-lg transition-colors cursor-pointer">
                    <X className="w-5 h-5 text-gray-400 hover:text-white" />
                  </button>
                </div>
                
                <div className="flex-1 overflow-y-auto overscroll-contain p-4 pb-28 flex flex-col gap-6 touch-pan-y [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-white/20 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-track]:bg-transparent">
                  
                  {/* Actions Section */}
                  <div>
                    <h4 className="text-xs font-black text-zinc-400 uppercase tracking-widest mb-3 flex items-center gap-2">
                      <Target className="w-4 h-4 text-[#F35F03]" /> Actions
                    </h4>
                    <button
                      onClick={handleShareToChat}
                      disabled={isShared}
                      className={`w-full py-3.5 ${isShared ? 'bg-emerald-600' : 'bg-[#F35F03] hover:bg-[#ff6e1a] shadow-[0_0_20px_rgba(243,95,3,0.35)] active:scale-95'} text-white font-black text-xs uppercase tracking-widest rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer`}
                    >
                      {isShared ? (
                        <>✅ SENT TO CHAT</>
                      ) : (
                        <><Send className="w-4 h-4" /> Share to Chat</>
                      )}
                    </button>
                  </div>

                  {/* Roster & Colors Section */}
                  <div>
                    <h4 className="text-xs font-black text-zinc-400 uppercase tracking-widest mb-3 flex items-center gap-2">
                      <Palette className="w-4 h-4 text-[#F35F03]" /> Team Colors
                    </h4>
                    <div className="flex flex-col gap-2">
                      {activeMembersColors.map(c => {
                        const isYou = user?.id === c.member?.id;
                        return (
                          <div key={c.id} className={`flex items-center gap-3 p-2.5 rounded-xl border transition-all ${isYou ? 'bg-[#F35F03]/10 border-[#F35F03]/40 shadow-[0_0_15px_rgba(243,95,3,0.15)]' : 'bg-zinc-900/50 border-white/5'}`}>
                            <div
                              className="w-8 h-8 rounded-full border-2 border-white/20 flex items-center justify-center text-xs font-black text-white/90 shadow-md shrink-0"
                              style={{ backgroundColor: c.hex }}
                            >
                              {c.member?.ign?.charAt(0).toUpperCase() || '?'}
                            </div>
                            <div className="flex flex-col overflow-hidden">
                              <span className="text-sm font-bold text-white truncate">
                                {c.member?.ign || 'Unknown'} {isYou && <span className="text-[#F35F03] text-xs ml-1 font-bold">(You)</span>}
                              </span>
                              <span className="text-[10px] text-zinc-400 uppercase font-black">
                                {isYou ? 'Your Drawing Color' : 'Teammate'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="h-px w-full bg-white/5" />

                  {/* Tactical Board & Maps Section */}
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                        <Map className="w-4 h-4 text-[#F35F03]" /> Tactical Board & Maps
                      </h4>
                    </div>

                    {/* 1. Custom Map Upload Button */}
                    <input 
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleCustomMapUpload}
                    />
                    
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploadingMap}
                      className="w-full mb-3 flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl border border-dashed border-[#F35F03]/50 hover:border-[#F35F03] bg-[#F35F03]/10 hover:bg-[#F35F03]/20 text-[#F35F03] font-black text-xs uppercase tracking-wider transition-all shadow-md active:scale-98"
                    >
                      {uploadingMap ? (
                        <>
                          <div className="w-4 h-4 border-2 border-[#F35F03] border-t-transparent rounded-full animate-spin" />
                          <span>Uploading Map...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-4 h-4" />
                          <span>Upload Custom Map / Image</span>
                        </>
                      )}
                    </button>

                    <div className="flex flex-col gap-2.5">
                      {/* 2. Tactical Whiteboard (Default) */}
                      <button
                        onClick={() => {
                          handleMapChange('whiteboard');
                          setShowMapSelect(false);
                        }}
                        className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all ${isWhiteboard ? 'bg-orange-600/15 border-2 border-[#F35F03] text-white shadow-[0_0_15px_rgba(243,95,3,0.2)]' : 'bg-black/30 border border-white/5 text-gray-400 hover:bg-white/5 hover:text-white'}`}
                      >
                        <div className="w-14 h-14 rounded-lg bg-white flex items-center justify-center shrink-0 border border-slate-300 shadow-sm relative overflow-hidden">
                          <div 
                            className="absolute inset-0 opacity-40" 
                            style={{ backgroundImage: 'radial-gradient(#64748b 1px, transparent 1px)', backgroundSize: '8px 8px' }} 
                          />
                          <Square className="w-5 h-5 text-slate-800 relative z-10" />
                        </div>
                        <div className="flex flex-col text-left flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-black text-white truncate">Tactical Whiteboard</span>
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#F35F03]/20 text-[#F35F03] font-black uppercase">DEFAULT</span>
                          </div>
                          <span className="text-[11px] text-gray-400 truncate">Clean white page for custom tactics</span>
                        </div>
                        {isWhiteboard && (
                          <div className="w-2.5 h-2.5 rounded-full bg-[#F35F03] shrink-0 shadow-[0_0_8px_#F35F03]" />
                        )}
                      </button>

                      {/* 3. Uploaded Custom Maps */}
                      {allCustomMaps.length > 0 && (
                        <div className="flex flex-col gap-2 pt-2">
                          <span className="text-[10px] font-black text-zinc-500 uppercase tracking-widest px-1">
                            Uploaded Custom Maps ({allCustomMaps.length})
                          </span>
                          {allCustomMaps.map(custom => {
                            const isSelected = selectedMap === custom.id;
                            return (
                              <div
                                key={custom.id}
                                onClick={() => {
                                  handleMapChange(custom.id);
                                  setShowMapSelect(false);
                                }}
                                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer transition-all ${isSelected ? 'bg-orange-600/15 border-2 border-[#F35F03] text-white shadow-[0_0_15px_rgba(243,95,3,0.2)]' : 'bg-black/30 border border-white/5 text-gray-400 hover:bg-white/5 hover:text-white'}`}
                              >
                                <div className="w-14 h-14 rounded-lg bg-black/60 overflow-hidden shrink-0 border border-white/10">
                                  <img src={custom.url} alt={custom.name} className="w-full h-full object-cover" />
                                </div>
                                <div className="flex flex-col text-left flex-1 min-w-0">
                                  <span className="text-sm font-bold text-white truncate">{custom.name}</span>
                                  <span className="text-[10px] text-zinc-400 truncate">Uploaded by {custom.uploadedBy || 'Player'}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteCustomMap(e, custom.id)}
                                  className="p-1.5 text-zinc-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                                  title="Remove map"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                                {isSelected && (
                                  <div className="w-2.5 h-2.5 rounded-full bg-[#F35F03] shrink-0 shadow-[0_0_8px_#F35F03]" />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                    </div>
                  </div>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>

      {/* Global Modals for Top Bar */}
      <AnimatePresence>
        {showObjectsMenu && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            style={{ left: objMenuPos.left, top: objMenuPos.top }}
            className="fixed w-64 bg-zinc-950 border border-white/10 rounded-xl shadow-2xl z-[100] p-2 origin-top-left"
          >
            <div className="text-[10px] font-black text-zinc-400 uppercase tracking-widest px-2 pb-1 border-b border-white/10 mb-2">Place Map Object</div>
            <div className="grid grid-cols-2 gap-2">
              {['drop', 'enemy', 'attack', 'hold', 'scout', 'rotation', 'loot', 'target'].map(objType => {
                const Icon = OBJECT_ICONS[objType] || Target;
                return (
                  <button
                    key={objType}
                    onClick={() => { handleAddObject(objType); setShowObjectsMenu(false); }}
                    className="flex items-center gap-2 p-2 bg-zinc-900/50 hover:bg-[#F35F03]/20 rounded-lg transition-colors border border-white/5 hover:border-[#F35F03]/40 group"
                  >
                    <Icon className="w-4 h-4 text-zinc-400 group-hover:text-[#F35F03]" />
                    <span className="text-[10px] font-bold text-zinc-400 uppercase group-hover:text-white truncate">{objType}</span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex flex-col sm:flex-row flex-1 relative overflow-hidden">
        
        {/* CENTER EXPORT CONTAINER (Map + Canvas + Objects) */}
        <div className="flex-1 relative bg-[#0a0a0f] flex items-center justify-center p-2 sm:p-4 overflow-hidden order-1 sm:order-2">
          {/* Square aspect ratio container (1:1) */}
          <TransformWrapper
            ref={transformComponentRef}
            minScale={minScale}
            maxScale={20}
            initialScale={1}
            centerZoomedOut={true}
            onZoomStop={(ref) => setZoomScale(ref.state.scale)}
            onInit={(ref) => setZoomScale(ref.state.scale)}
            panning={{
              disabled: tool !== 'pan',
              excluded: ['draggable-object']
            }}
            pinch={{ step: 5, excluded: ['draggable-object'] }}
            doubleClick={{ disabled: true }}
            wheel={{ disabled: tool !== 'pan' }}
          >
            <TransformComponent wrapperStyle={{ width: '100%', height: '100%' }} contentStyle={{ width: 'max-content', height: 'max-content', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <div 
                ref={exportRef}
                className={`relative rounded-none sm:rounded-2xl overflow-hidden shadow-2xl border-0 sm:border ${isWhiteboard ? 'border-slate-300 bg-white' : 'border-white/10 bg-black'} shrink-0 min-w-[300px] min-h-[300px]`}
              >
                {/* 1. Tactical Whiteboard (Default) */}
                {isWhiteboard ? (
                  <div 
                    className="w-[850px] h-[850px] bg-white relative shadow-inner select-none flex flex-col justify-between p-6 overflow-hidden"
                    style={{
                      backgroundImage: 'radial-gradient(#94a3b8 1.3px, transparent 1.3px)',
                      backgroundSize: '28px 28px'
                    }}
                  >
                    {/* Header bar on Whiteboard */}
                    <div className="flex items-center justify-between text-[11px] font-black text-slate-400 uppercase tracking-widest pointer-events-none select-none">
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[#F35F03]" />
                        TACTICAL WHITEBOARD
                      </span>
                      <span>BATTLEHUB SQUAD</span>
                    </div>
                    {/* Footer on Whiteboard */}
                    <div className="flex items-center justify-between text-[10px] font-mono font-bold text-slate-300 pointer-events-none select-none">
                      <span>GRID: 28px TACTICAL</span>
                      <span>READY FOR ROTATIONS & STRATEGY</span>
                    </div>
                  </div>
                ) : currentMapUrl ? (
                  <>
                    {mapLoading && (
                      <div className="absolute inset-0 z-30 bg-black/60 flex flex-col items-center justify-center pointer-events-none backdrop-blur-xs">
                         <div className="w-8 h-8 border-2 border-[#F35F03] border-t-transparent rounded-full animate-spin mb-2" />
                         <span className="text-[10px] font-black text-zinc-400 uppercase tracking-widest">Loading Map...</span>
                      </div>
                    )}
                    <img 
                      src={currentMapUrl}
                      alt="Map"
                      crossOrigin="anonymous"
                      className={`block pointer-events-none transition-opacity duration-300 max-w-[1400px] max-h-[1400px] object-contain ${mapLoading ? 'opacity-40' : 'opacity-90'}`}
                      draggable={false}
                      ref={(img) => {
                        if (img && img.complete && mapLoading) {
                          setMapLoading(false);
                        }
                      }}
                      onLoad={(e) => {
                        const img = e.target;
                        const wrapper = document.querySelector('.react-transform-wrapper');
                        if (wrapper && img) {
                          const scaleX = wrapper.offsetWidth / img.offsetWidth;
                          const scaleY = wrapper.offsetHeight / img.offsetHeight;
                          const fitScale = Math.min(scaleX, scaleY);
                          setMinScale(fitScale);
                        }
                        setMapLoading(false);
                      }}
                      onError={(e) => {
                        if (currentMapUrl && !e.target.src.includes('wsrv.nl') && !currentMapUrl.startsWith('data:')) {
                          e.target.src = `https://wsrv.nl/?url=${encodeURIComponent(currentMapUrl)}`;
                        } else {
                          setMapLoading(false);
                        }
                      }}
                    />
                  </>
                ) : null}

                {/* Fallback Grid if map fails or isn't loaded (only for non-whiteboard) */}
                {!isWhiteboard && (
                  <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.05)_1px,transparent_1px)] bg-[size:40px_40px] pointer-events-none opacity-20" />
                )}

                {/* Drawing Canvas */}
                <div className={tool === 'pan' ? 'pointer-events-none absolute inset-0' : 'absolute inset-0'}>
                  <StrategyCanvas 
                    lines={currentDrawings}
                    onLinesChange={handleLinesChange}
                    onAddNumber={handleAddNumber}
                    onAddText={handleAddText}
                    onLivePing={handleLivePing}
                    tool={tool}
                    color={color}
                    user={user}
                    zoomScale={zoomScale}
                  />
                </div>

                {/* Drag & Drop Overlay */}
                <StrategyObjects 
                  objects={currentObjects}
                  markers={currentMarkers}
                  onUpdateObject={updateObjectPos}
                  onUpdateMarker={updateMarkerPos}
                  onRemoveObject={removeObject}
                  onRemoveMarker={removeMarker}
                />
                
                {/* Watermark for Exported Image */}
                <div className={`absolute bottom-4 right-4 ${isWhiteboard ? 'text-slate-400/40' : 'text-white/30'} font-black text-2xl uppercase tracking-widest pointer-events-none opacity-0`} data-export-watermark>
                  BATTLEHUB STRATEGY
                </div>
              </div>
            </TransformComponent>
          </TransformWrapper>
        </div>

        {/* TOOLBAR (Left on desktop, Bottom on mobile) */}
        <div className="sm:w-14 w-full h-16 sm:h-auto shrink-0 bg-black sm:border-r border-t sm:border-t-0 border-white/10 flex sm:flex-col flex-row items-center sm:py-4 px-2 gap-2 sm:gap-3 z-40 order-2 sm:order-1 overflow-x-auto sm:overflow-y-visible [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
          {/* Drawing Tools */}
          <div className="flex sm:flex-col flex-row gap-2 sm:w-full sm:px-2 shrink-0">
            {TOOLS.filter(t => !['line', 'rect', 'circle'].includes(t.id)).map(t => (
              <button
                key={t.id}
                onClick={() => setTool(t.id)}
                className={`p-2.5 flex justify-center items-center rounded-xl transition-all ${tool === t.id ? 'bg-[#F35F03]/20 text-[#F35F03] border border-[#F35F03]/40 shadow-[0_0_12px_rgba(243,95,3,0.25)]' : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/5'}`}
                title={t.label}
              >
                <t.icon className="w-5 h-5" />
              </button>
            ))}
          </div>

          <div className="sm:w-8 w-px sm:h-px h-8 bg-white/10 shrink-0 my-1" />

          {/* Quick Color Swatches */}
          <div className="flex sm:flex-col flex-row gap-1.5 items-center justify-center shrink-0">
            {COLORS.slice(0, 5).map(c => (
              <button
                key={c.id}
                onClick={() => setColor(c.hex)}
                className={`w-4 h-4 sm:w-4 sm:h-4 rounded-full transition-transform ${color === c.hex ? 'scale-125 ring-2 ring-[#F35F03] shadow-[0_0_8px_rgba(243,95,3,0.5)]' : 'opacity-60 hover:opacity-100 hover:scale-110'}`}
                style={{ backgroundColor: c.hex }}
                title={`Color: ${c.id}`}
              />
            ))}
          </div>
        </div>


      </div>
      
      {/* Global Fixed Tooltip for Colors */}
      {hoveredTooltip && (
        <div 
          className="fixed z-[9999] px-2 py-1 bg-black/95 border border-white/10 text-white text-[11px] font-bold rounded pointer-events-none whitespace-nowrap transform -translate-x-1/2 sm:-translate-x-0 -translate-y-1/2 shadow-lg"
          style={{ top: hoveredTooltip.top, left: hoveredTooltip.left }}
        >
          {hoveredTooltip.name}
        </div>
      )}
    </div>
  );
}
