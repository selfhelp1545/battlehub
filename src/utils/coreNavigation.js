/**
 * Core Navigation & Tab Normalization Utilities
 * Pure helper functions with zero UI or circular dependencies.
 */

export function getCoreTabKey(pathname) {
  if (!pathname) return null;
  const p = pathname.toLowerCase().trim();
  if (p === '/' || p === '/home') return 'home';
  if (p === '/tournaments') return 'tournaments';
  if (p === '/profile') return 'profile';
  if (p === '/community') return 'community';
  if (p === '/mediafeed') return 'mediafeed';
  return null;
}
