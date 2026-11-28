/**
 * Capacitor Native Bridge
 * Provides native Android features: Push Notifications, Share, Haptics, StatusBar, etc.
 * This file is the bridge between our React web app and Android native APIs.
 */

let isNative = false;

// Detect if running inside Capacitor (Android/iOS)
const tryLoadCapacitor = async () => {
  try {
    const { Capacitor } = await import('@capacitor/core');
    isNative = Capacitor.isNativePlatform();
    return Capacitor;
  } catch {
    return null;
  }
};

// ─── Status Bar ────────────────────────────────────────────────────────────────
export const setupStatusBar = async () => {
  try {
    const cap = await tryLoadCapacitor();
    if (!cap || !isNative) return;
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#0a0a0c' });
    await StatusBar.setOverlaysWebView({ overlay: false });
  } catch (e) {
    console.warn('StatusBar plugin not available:', e);
  }
};

// ─── Splash Screen ─────────────────────────────────────────────────────────────
export const hideSplashScreen = async () => {
  try {
    const cap = await tryLoadCapacitor();
    if (!cap || !isNative) return;
    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide({ fadeOutDuration: 300 });
  } catch (e) {
    console.warn('SplashScreen plugin not available:', e);
  }
};

// ─── Push Notifications ────────────────────────────────────────────────────────
export const setupPushNotifications = async () => {
  try {
    const cap = await tryLoadCapacitor();
    if (!cap || !isNative) return;
    const { PushNotifications } = await import('@capacitor/push-notifications');

    // Attach listeners FIRST before register
    PushNotifications.addListener('registration', async (token) => {
      console.log('[NativeBridge] FCM Token:', token.value?.substring(0, 30) + '...');
      if (token?.value) {
        localStorage.setItem('fcm_token', token.value);
        window.dispatchEvent(new CustomEvent('fcmTokenReceived', { detail: token.value }));
        try {
          const cached = localStorage.getItem('bh_cached_auth_user') || localStorage.getItem('bh_cached_profile_v2');
          if (cached) {
            const u = JSON.parse(cached);
            if (u?.id) {
              const { supabase } = await import('@/lib/supabaseClient');
              const lookup = u.auth_id && u.auth_id !== u.id
                ? `id.eq.${u.id},auth_id.eq.${u.auth_id}`
                : `id.eq.${u.id}`;
              await supabase.from('users').update({ fcm_token: token.value }).or(lookup);
              console.log('[NativeBridge] ✅ FCM Token directly saved to Supabase for:', u.id);
            }
          }
        } catch (e) {
          console.warn('[NativeBridge] Failed to sync FCM token to Supabase:', e);
        }
      }
    });

    PushNotifications.addListener('registrationError', (error) => {
      console.error('FCM registration error:', error);
    });

    PushNotifications.addListener('pushNotificationReceived', (notification) => {
      console.log('Push received:', notification);
      window.dispatchEvent(new CustomEvent('pushNotificationReceived', { detail: notification }));
    });

    const permission = await PushNotifications.requestPermissions();
    if (permission.receive === 'granted') {
      await PushNotifications.register();
    }

    PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      console.log('Push action:', action);
      window.dispatchEvent(new CustomEvent('pushNotificationActionPerformed', { detail: action }));
    });
  } catch (e) {
    console.warn('PushNotifications plugin not available:', e);
  }
};

// ─── Share ─────────────────────────────────────────────────────────────────────
export const nativeShare = async ({ title, text, url }) => {
  try {
    const cap = await tryLoadCapacitor();
    if (!cap || !isNative) {
      // Fallback to Web Share API
      if (navigator.share) {
        await navigator.share({ title, text, url });
        return true;
      }
      return false;
    }
    const { Share } = await import('@capacitor/share');
    await Share.share({ title, text, url, dialogTitle: title });
    return true;
  } catch (e) {
    console.warn('Share failed:', e);
    return false;
  }
};

// ─── Clipboard ─────────────────────────────────────────────────────────────────
export const nativeCopy = (text) => {
  if (!text) return false;

  let copied = false;

  // 1. Synchronous execCommand: Must run immediately in the click tick for mobile browsers
  try {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.cssText = "position:fixed;top:0;left:0;width:2em;height:2em;padding:0;border:none;outline:none;box-shadow:none;background:transparent;opacity:0;pointer-events:none;z-index:-9999";
    document.body.appendChild(textArea);

    if (navigator.userAgent.match(/ipad|ipod|iphone/i)) {
      textArea.contentEditable = "true";
      textArea.readOnly = false;
      const range = document.createRange();
      range.selectNodeContents(textArea);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      textArea.setSelectionRange(0, 999999);
    } else {
      textArea.focus();
      textArea.select();
      if (textArea.setSelectionRange) {
        textArea.setSelectionRange(0, 999999);
      }
    }

    copied = document.execCommand("copy");
    document.body.removeChild(textArea);
  } catch (e) {
    console.warn("execCommand copy failed:", e);
  }

  // 2. Also trigger navigator.clipboard.writeText asynchronously to update modern clipboard
  if (navigator?.clipboard?.writeText) {
    try {
      navigator.clipboard.writeText(text).then(() => {
        copied = true;
      }).catch(() => {});
    } catch (e) {}
  }

  // 3. Also trigger Capacitor Native Clipboard asynchronously for Android/iOS native app
  try {
    import("@capacitor/clipboard").then(({ Clipboard }) => {
      Clipboard.write({ string: text }).catch(() => {});
    }).catch(() => {});
  } catch (e) {}

  return copied || !!navigator?.clipboard?.writeText;
};

export const nativeCopyImage = async (imageUrl) => {
  if (!imageUrl) return false;
  let cleanUrl = imageUrl.split("::")[0].trim();
  const originalUrl = cleanUrl;

  // Convert CloudFront to direct S3 which has Access-Control-Allow-Origin: *
  if (cleanUrl.includes("d3chx8gzg76fvd.cloudfront.net")) {
    cleanUrl = cleanUrl.replace("https://d3chx8gzg76fvd.cloudfront.net", "https://battlehub-media-1784210469.s3.us-east-1.amazonaws.com");
  }

  try {
    // Fetch image as blob from CORS-enabled S3
    const response = await fetch(cleanUrl, { mode: "cors" });
    if (!response.ok) throw new Error("Failed to fetch image: " + response.status);
    const blob = await response.blob();

    // 1. In native Capacitor: convert blob to base64 and copy via Clipboard.write({ image })
    try {
      const { Clipboard } = await import("@capacitor/clipboard");
      const reader = new FileReader();
      const base64Promise = new Promise((resolve, reject) => {
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = reject;
      });
      reader.readAsDataURL(blob);
      const base64Data = await base64Promise;
      if (typeof base64Data === "string") {
        await Clipboard.write({ image: base64Data });
        return true;
      }
    } catch (capErr) {
      // Not in Capacitor, continue to web fallback
    }

    // 2. In modern Web Browsers: write PNG to system clipboard via ClipboardItem
    if (navigator?.clipboard?.write && window.ClipboardItem) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      const blobUrl = URL.createObjectURL(blob);
      await new Promise((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = reject;
        img.src = blobUrl;
      });

      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(blobUrl);

      const pngBlob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      if (pngBlob) {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": pngBlob })
        ]);
        return true;
      }
    }
  } catch (err) {
    console.warn("Direct image copy to clipboard failed:", err);
  }

  // 3. Fallback: copy the image URL as text
  try {
    const fallbackCopied = await nativeCopy(originalUrl);
    return fallbackCopied;
  } catch (e) {
    console.warn("Image URL text copy fallback failed:", e);
  }

  return false;
};
// ─── Haptics ───────────────────────────────────────────────────────────────────
export const hapticImpact = async (style = 'medium') => {
  try {
    const cap = await tryLoadCapacitor();
    if (cap && isNative) {
      const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
      const styleMap = {
        light: ImpactStyle.Light,
        medium: ImpactStyle.Medium,
        heavy: ImpactStyle.Heavy,
      };
      await Haptics.impact({ style: styleMap[style] || ImpactStyle.Medium });
      return;
    }
  } catch (e) {}

  // Web fallback for mobile browsers (Chrome / Edge / Firefox on Android)
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (style === 'light') navigator.vibrate(12);
      else if (style === 'medium') navigator.vibrate(22);
      else if (style === 'heavy') navigator.vibrate(35);
    }
  } catch (_) {}
};

export const hapticNotification = async (type = 'success') => {
  try {
    const cap = await tryLoadCapacitor();
    if (cap && isNative) {
      const { Haptics, NotificationType } = await import('@capacitor/haptics');
      const typeMap = {
        success: NotificationType.Success,
        warning: NotificationType.Warning,
        error: NotificationType.Error,
      };
      await Haptics.notification({ type: typeMap[type] || NotificationType.Success });
      return;
    }
  } catch (e) {}

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (type === 'success') navigator.vibrate([15, 40, 15]);
      else if (type === 'warning') navigator.vibrate([25, 40, 25]);
      else if (type === 'error') navigator.vibrate([40, 60, 40]);
    }
  } catch (_) {}
};

// ─── App (Back button, State) ──────────────────────────────────────────────────
export const setupAppListeners = async () => {
  try {
    const cap = await tryLoadCapacitor();
    if (!cap || !isNative) return;
    const { App } = await import('@capacitor/app');

    App.addListener('backButton', async ({ canGoBack }) => {
      try {
        const { handleNativeHardwareBack } = await import('@/lib/backNavigation');
        handleNativeHardwareBack({ canGoBack, App });
      } catch (e) {
        if (canGoBack) {
          window.history.back();
        } else {
          App.exitApp();
        }
      }
    });

    App.addListener('appStateChange', ({ isActive }) => {
      window.dispatchEvent(new CustomEvent('appStateChange', { detail: { isActive } }));
    });
  } catch (e) {
    console.warn('App plugin not available:', e);
  }
};

// ─── Keyboard ─────────────────────────────────────────────────────────────────
export const setupKeyboard = async () => {
  try {
    const cap = await tryLoadCapacitor();
    if (!cap || !isNative) return;
    const { Keyboard } = await import('@capacitor/keyboard');

    Keyboard.addListener('keyboardWillShow', (info) => {
      document.documentElement.style.setProperty('--keyboard-height', `${info.keyboardHeight}px`);
      document.body.classList.add('keyboard-open');
    });

    Keyboard.addListener('keyboardWillHide', () => {
      document.documentElement.style.setProperty('--keyboard-height', '0px');
      document.body.classList.remove('keyboard-open');
    });
  } catch (e) {
    console.warn('Keyboard plugin not available:', e);
  }
};

// ─── Initialize all native features ───────────────────────────────────────────
export const initializeNativeFeatures = async () => {
  await setupStatusBar();
  await setupPushNotifications();
  await setupAppListeners();
  await setupKeyboard();
  // Hide splash immediately for instantaneous call pickup and screen render
  hideSplashScreen();
};

// ─── Launcher Chat Shortcut (Pinned Shortcut) ─────────────────────────────────
export const createChatShortcut = async (options = {}) => {
  try {
    if (!isNative) return { supported: false, requested: false };
    const { registerPlugin } = await import('@capacitor/core');
    const NativeCall = registerPlugin('NativeCall');
    return await NativeCall.createChatShortcut(options);
  } catch (e) {
    console.warn('createChatShortcut failed:', e);
    return { supported: false, requested: false };
  }
};

// ─── Native Document Viewer ─────────────────────────────────────────────────
export const openDocument = async (url, mimeType) => {
  try {
    if (isNative) {
      const { registerPlugin } = await import('@capacitor/core');
      const NativeCall = registerPlugin('NativeCall');
      return await NativeCall.openDocument({ url, mimeType });
    }
  } catch (e) {
    console.warn('Native openDocument failed, falling back to window.open:', e);
  }
  // Universal browser fallback
  window.open(url, '_blank', 'noopener,noreferrer');
};

// ─── Pending Chat & Share Helpers ───────────────────────────────────────────
export const getPendingChat = async () => {
  try {
    if (!isNative) return { chatId: null };
    const { registerPlugin } = await import('@capacitor/core');
    const NativeCall = registerPlugin('NativeCall');
    return await NativeCall.getPendingChat();
  } catch (e) {
    return { chatId: null };
  }
};

export const clearPendingChat = async () => {
  try {
    if (!isNative) return;
    const { registerPlugin } = await import('@capacitor/core');
    const NativeCall = registerPlugin('NativeCall');
    await NativeCall.clearPendingChat();
  } catch (e) {}
};

export const getPendingShare = async () => {
  try {
    if (!isNative) return { hasShare: false };
    const { registerPlugin } = await import('@capacitor/core');
    const NativeCall = registerPlugin('NativeCall');
    return await NativeCall.getPendingShare();
  } catch (e) {
    return { hasShare: false };
  }
};

export const clearPendingShare = async () => {
  try {
    if (!isNative) return;
    const { registerPlugin } = await import('@capacitor/core');
    const NativeCall = registerPlugin('NativeCall');
    await NativeCall.clearPendingShare();
  } catch (e) {}
};

export { isNative };
