import { auth } from '@/api/firebaseClient';
import { onAuthStateChanged } from "firebase/auth";
import { supabase } from "@/lib/supabaseClient";

import React, { useState, useEffect } from "react";



import { useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import OrganiserCelebrationModal from "./organiser/OrganiserCelebrationModal";
import { db, doc, collection, query, where, orderBy, limit, startAfter, startAt, limitToLast, getDoc, getDocs, onSnapshot, writeBatch, serverTimestamp, arrayUnion, arrayRemove, Timestamp, setDoc, updateDoc, deleteDoc, addDoc, increment } from '@/lib/supabaseAdapter';

// Dummy Firebase stubs




export default function GlobalOrganiserCelebrationHandler() {
  const [currentUser, setCurrentUser] = useState(null);
  const [isOpen, setIsOpen] = useState(false);
  const [subDetails, setSubDetails] = useState(null);
  const navigate = useNavigate();

  // 1. Auth Listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return () => { if (typeof unsub === 'function') unsub(); };
  }, []);

  // 2. Real-Time User Document Listener
  useEffect(() => {
    if (!currentUser?.uid) return;

    const userDocRef = doc(db, "users", currentUser.uid);
    const unsubDoc = onSnapshot(userDocRef, (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();

      // Never show celebration to admins
      if (data?.role === 'admin') return;

      const isOrganiser = Boolean(
        data?.role === 'organiser' ||
        data?.is_organiser === true ||
        data?.isOrganizerPro === true ||
        data?.organiser_tier ||
        (data?.organiser_subscription && data?.organiser_subscription.status === 'active') ||
        (data?.subscription && data?.subscription.status === 'active')
      );

      if (isOrganiser) {
        const sub = data.organiser_subscription || data.subscription || {};
        
        // Only celebrate if it's a freshly granted subscription (within the last 5 minutes)
        const subStartTime = sub.starts_at || sub.activatedAt;
        if (!subStartTime) return; 

        const now = new Date().getTime();
        const startTime = new Date(subStartTime).getTime();
        const ageInMinutes = (now - startTime) / (1000 * 60);

        if (ageInMinutes < 5) {
          const subKey = sub.paymentId || sub.plan_id || sub.planId || subStartTime;
          const celebratedKey = `bh_celebrated_global_${currentUser.uid}_${subKey}`;

          // If not celebrated yet on this device for this specific recent sub
          if (!localStorage.getItem(celebratedKey)) {
            localStorage.setItem(celebratedKey, "true");
            setSubDetails({
              ...sub,
              userName: data.name || data.username || currentUser.displayName || 'Organiser',
              expiresAt: sub.expiresAt || sub.expires_at
            });
            setIsOpen(true);
          }
        }
      }
    }, (err) => {
      console.warn("Global celebration snapshot error:", err);
    });

    return () => unsubDoc();
  }, [currentUser]);

  return (
    <OrganiserCelebrationModal
      isOpen={isOpen}
      onClose={() => setIsOpen(false)}
      subscriptionDetails={subDetails}
      onOpenConsole={() => {
        setIsOpen(false);
        navigate(createPageUrl("OrganiserDashboard"));
      }}
    />
  );
}
