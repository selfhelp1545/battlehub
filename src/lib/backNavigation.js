import { useEffect, useRef } from "react";
import { toast } from "sonner";

/**
 * Centralized Back Navigation & Overlay Stack Coordinator for BattleHub.
 * Handles both Mobile Browser / PWA (`popstate`) and Capacitor Android (`backButton`)
 * with strict LIFO overlay ordering, zero double-pops, and root exit protection.
 */

const activeHandlers = []; // [{ id, close, poppedByBrowser }]
const closedOverlayIds = new Set();

let initialized = false;
let ignoreNextPopstateCount = 0;
let hadRootGuard = false;
let lastExitPressAt = 0;
let rearmTimerId = null;
let hasUserActivation = false;
let pendingSyncScheduled = false;

let routerNavigateFn = null;
let currentPathname = typeof window !== "undefined" ? window.location.pathname : "/";
let nativeMode = false;

export function isHomePath(pathname = "/") {
  const clean = String(pathname || "/").trim().toLowerCase();
  return clean === "/" || clean === "" || clean === "/home";
}

function getRouterIdx() {
  if (typeof window === "undefined") return 0;
  const idx = window.history.state?.idx;
  return typeof idx === "number" ? idx : 0;
}

function getCurrentHistoryStack() {
  if (typeof window === "undefined") return [];
  const stack = window.history.state?.bhOverlayStack;
  return Array.isArray(stack) ? stack : [];
}

function pushRootGuard() {
  if (typeof window === "undefined" || nativeMode) return;
  if (!hasUserActivation) return;
  if (activeHandlers.length > 0) return;
  if (getRouterIdx() !== 0) return;
  if (window.history.state?.bhRootGuard) {
    hadRootGuard = true;
    return;
  }
  if (Date.now() - lastExitPressAt < 2100) return;

  try {
    const baseState =
      window.history.state && typeof window.history.state === "object"
        ? window.history.state
        : {};
    window.history.pushState(
      { ...baseState, bhRootGuard: true },
      "",
      window.location.href
    );
    hadRootGuard = true;
  } catch (e) {}
}

function syncHistoryWithActiveStack() {
  pendingSyncScheduled = false;
  if (typeof window === "undefined") return;

  const histStack = getCurrentHistoryStack();
  if (histStack.length === 0) return;

  const activeIds = new Set(activeHandlers.map((h) => h.id));
  let popCount = 0;
  for (let i = histStack.length - 1; i >= 0; i--) {
    if (!activeIds.has(histStack[i])) {
      closedOverlayIds.add(histStack[i]);
      popCount++;
    } else {
      break;
    }
  }

  if (popCount > 0) {
    ignoreNextPopstateCount += 1;
    try {
      window.history.go(-popCount);
    } catch (e) {
      ignoreNextPopstateCount = Math.max(0, ignoreNextPopstateCount - 1);
    }
  }
}

function scheduleSyncHistory() {
  if (pendingSyncScheduled) return;
  pendingSyncScheduled = true;
  queueMicrotask(syncHistoryWithActiveStack);
}

function handleGlobalPopState(e) {
  const nextState = e?.state && typeof e.state === "object" ? e.state : {};

  if (ignoreNextPopstateCount > 0) {
    ignoreNextPopstateCount--;
    hadRootGuard = Boolean(nextState.bhRootGuard);
    return;
  }

  // Check if any currently open overlays were popped off history
  const nextOverlayIds = Array.isArray(nextState.bhOverlayStack)
    ? nextState.bhOverlayStack
    : [];
  const nextIdSet = new Set(nextOverlayIds);

  const poppedHandlers = [];
  for (let i = activeHandlers.length - 1; i >= 0; i--) {
    if (!nextIdSet.has(activeHandlers[i].id)) {
      poppedHandlers.push(activeHandlers[i]);
    }
  }

  if (poppedHandlers.length > 0) {
    // Close popped overlays in top-down order without re-popping history
    for (const handler of poppedHandlers) {
      handler.poppedByBrowser = true;
      const idx = activeHandlers.indexOf(handler);
      if (idx !== -1) activeHandlers.splice(idx, 1);
    }
    for (const handler of poppedHandlers) {
      try {
        handler.close?.();
      } catch (err) {
        console.warn("Back handler close failed:", err);
      }
    }
    hadRootGuard = Boolean(nextState.bhRootGuard);
    return;
  }

  // Skip past stale overlay sentinels left behind by forward route navigation
  if (
    nextState.bhOverlayId &&
    closedOverlayIds.has(nextState.bhOverlayId) &&
    activeHandlers.length === 0
  ) {
    hadRootGuard = Boolean(nextState.bhRootGuard);
    try {
      window.history.back();
    } catch (err) {}
    return;
  }

  // Intercept browser/PWA back at app root so 1 tap doesn't exit the whole app
  if (!nativeMode && hadRootGuard && !nextState.bhRootGuard) {
    hadRootGuard = false;
    const pathNow = window.location.pathname || "/";
    if (!isHomePath(pathNow)) {
      if (routerNavigateFn) {
        routerNavigateFn("/", { replace: true });
      }
      setTimeout(() => pushRootGuard(), 60);
      return;
    }

    lastExitPressAt = Date.now();
    toast("Press back again to exit", { id: "bh-exit-toast", duration: 2000 });
    if (rearmTimerId) clearTimeout(rearmTimerId);
    rearmTimerId = setTimeout(() => {
      pushRootGuard();
    }, 2200);
    return;
  }

  hadRootGuard = Boolean(nextState.bhRootGuard);
}

function ensureInitialized() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  hadRootGuard = Boolean(window.history.state?.bhRootGuard);
  window.addEventListener("popstate", handleGlobalPopState);

  const onUserActivation = () => {
    hasUserActivation = true;
    pushRootGuard();
  };
  window.addEventListener("pointerdown", onUserActivation, { passive: true });
  window.addEventListener("keydown", onUserActivation, { passive: true });
}

export function setBackNavigationContext({ navigate, pathname, isNative } = {}) {
  ensureInitialized();
  if (navigate) routerNavigateFn = navigate;
  if (typeof pathname === "string") currentPathname = pathname;
  if (typeof isNative === "boolean") nativeMode = isNative;
  if (!nativeMode && hasUserActivation && getRouterIdx() === 0) {
    pushRootGuard();
  }
}

export function registerOverlayBackHandler(closeFn) {
  ensureInitialized();
  const id = `bh_ov_${Math.random().toString(36).slice(2, 10)}`;
  const entry = { id, close: closeFn, poppedByBrowser: false };
  activeHandlers.push(entry);

  try {
    const baseState =
      window.history.state && typeof window.history.state === "object"
        ? window.history.state
        : {};
    const prevStack = Array.isArray(baseState.bhOverlayStack)
      ? baseState.bhOverlayStack
      : [];
    window.history.pushState(
      {
        ...baseState,
        bhOverlayId: id,
        bhOverlayStack: [...prevStack, id],
      },
      "",
      window.location.href
    );
  } catch (e) {}

  return () => {
    const idx = activeHandlers.indexOf(entry);
    if (idx !== -1) {
      activeHandlers.splice(idx, 1);
    }
    if (entry.poppedByBrowser) {
      closedOverlayIds.add(id);
      return;
    }
    const histStack = getCurrentHistoryStack();
    if (histStack.includes(id)) {
      scheduleSyncHistory();
    } else {
      closedOverlayIds.add(id);
    }
  };
}

/**
 * Handles Capacitor Android hardware back button cleanly in one place.
 */
export function handleNativeHardwareBack({ canGoBack, App } = {}) {
  ensureInitialized();

  // 1. Close topmost registered overlay/drawer/modal/chat
  if (activeHandlers.length > 0) {
    const top = activeHandlers[activeHandlers.length - 1];
    try {
      top.close?.();
    } catch (e) {}
    return;
  }

  // 2. Fallback for any third-party open dialog/drawer in DOM
  const openModals = document.querySelectorAll(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [data-vaul-drawer][data-state="open"]'
  );
  if (openModals.length > 0) {
    const escEvent = new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      keyCode: 27,
      which: 27,
      bubbles: true,
    });
    document.dispatchEvent(escEvent);
    return;
  }

  // 3. Navigate back inside React Router stack when possible
  const idx = getRouterIdx();
  if (idx > 0 || canGoBack) {
    // Only call history.back if we actually have route history inside this session
    if (idx > 0) {
      window.history.back();
      return;
    }
  }

  // 4. At root of route history: return to Home if on another tab/page, else double-back to exit
  const pathNow = currentPathname || window.location.pathname || "/";
  if (!isHomePath(pathNow)) {
    if (routerNavigateFn) {
      routerNavigateFn("/", { replace: true });
    } else {
      window.history.back();
    }
    return;
  }

  const now = Date.now();
  if (now - lastExitPressAt < 2000) {
    try {
      App?.exitApp?.();
    } catch (e) {}
  } else {
    lastExitPressAt = now;
    toast("Press back again to exit", { id: "bh-exit-toast", duration: 2000 });
  }
}

/**
 * React hook for registering any modal, drawer, menu, chat, or fullscreen sub-view
 * with phone hardware/gesture back button support.
 */
export function useRegisterBackHandler(isOpen, closeFn) {
  const closeFnRef = useRef(closeFn);

  useEffect(() => {
    closeFnRef.current = closeFn;
  }, [closeFn]);

  useEffect(() => {
    if (!isOpen) return;
    return registerOverlayBackHandler(() => {
      closeFnRef.current?.();
    });
  }, [isOpen]);
}
