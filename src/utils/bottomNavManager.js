import { useEffect, useId } from "react";

// Reference-counted bottom navigation visibility manager
const hideTokens = new Set();

export function setBottomNavHidden(sourceId, hide) {
  if (typeof document === "undefined") return;

  if (hide) {
    hideTokens.add(sourceId);
  } else {
    hideTokens.delete(sourceId);
  }

  const shouldHide = hideTokens.size > 0;
  if (shouldHide) {
    document.body.classList.add("hide-bottom-nav");
  } else {
    document.body.classList.remove("hide-bottom-nav");
  }

  window.dispatchEvent(
    new CustomEvent("bottom-nav-visibility-change", {
      detail: { hidden: shouldHide, visible: !shouldHide }
    })
  );
}

export function isBottomNavHidden() {
  if (typeof document === "undefined") return false;
  return hideTokens.size > 0 || document.body.classList.contains("hide-bottom-nav");
}

/**
 * React hook to safely hide the Bottom Navigation while a drawer/chat is active.
 * Safe against race conditions and concurrent callers.
 */
export function useHideBottomNav(shouldHide = true, customId) {
  const generatedId = useId();
  const id = customId || generatedId;

  useEffect(() => {
    if (shouldHide) {
      setBottomNavHidden(id, true);
    } else {
      setBottomNavHidden(id, false);
    }

    return () => {
      setBottomNavHidden(id, false);
    };
  }, [shouldHide, id]);
}
