/**
 * Centralized application flavor configuration.
 * Controlled via Vite mode env (`VITE_APP_FLAVOR=playstore|standard`).
 */
export const APP_FLAVOR = String(import.meta.env?.VITE_APP_FLAVOR || 'playstore').trim().toLowerCase();
export const IS_PLAYSTORE = APP_FLAVOR === 'playstore';
export const IS_STANDARD = APP_FLAVOR === 'standard';
