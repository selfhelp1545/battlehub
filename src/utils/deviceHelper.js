import { Capacitor } from '@capacitor/core';

/**
 * Clean device name resolver for security email notifications
 */
export const getDeviceInfo = () => {
  if (typeof window === 'undefined') return 'Unknown Device';

  if (Capacitor.isNativePlatform()) {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) {
      const match = ua.match(/;\s*([^;]+)\s*Build/);
      const model = match ? match[1].trim() : 'Android Device';
      return `${model} (Android Mobile App)`;
    }
    return 'Android Mobile App';
  }

  const ua = navigator.userAgent || '';
  let browser = 'Web Browser';
  if (ua.includes('Edg')) browser = 'Edge';
  else if (ua.includes('Chrome')) browser = 'Chrome';
  else if (ua.includes('Safari') && !ua.includes('Chrome')) browser = 'Safari';
  else if (ua.includes('Firefox')) browser = 'Firefox';

  let os = 'Unknown OS';
  if (ua.includes('Windows')) os = 'Windows PC';
  else if (ua.includes('Macintosh') || ua.includes('Mac OS')) os = 'macOS';
  else if (ua.includes('Android')) os = 'Android Mobile';
  else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS Device';
  else if (ua.includes('Linux')) os = 'Linux';

  return `${os} • ${browser} Browser`;
};

/**
 * Returns a persistent device fingerprint to detect new browser/device logins
 */
export const getDeviceFingerprint = () => {
  if (typeof window === 'undefined') return 'unknown_device';
  try {
    let fp = localStorage.getItem('bh_device_fingerprint');
    if (!fp) {
      fp = 'dev_' + Math.random().toString(36).substring(2, 12) + '_' + Date.now().toString(36);
      localStorage.setItem('bh_device_fingerprint', fp);
    }
    return fp;
  } catch {
    return 'browser_session';
  }
};
