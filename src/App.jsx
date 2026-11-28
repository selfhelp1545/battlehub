import './App.css'
import { Toaster } from "@/components/ui/toaster"
import { Toaster as SonnerToaster } from "@/components/ui/sonner"
import React, { useEffect, Suspense, startTransition } from 'react'
import { initializeNativeFeatures } from '@/lib/nativeBridge'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import VisualEditAgent from '@/lib/VisualEditAgent'
import NavigationTracker from '@/lib/NavigationTracker'
import KeepAliveManager from '@/components/navigation/KeepAliveManager';
import { pagesConfig } from './pages.config'
import { BrowserRouter as Router, Route, Routes, Navigate, useLocation } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import { PresenceProvider } from '@/lib/PresenceContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import { ThemeProvider } from '@/components/ThemeProvider';
import ErrorBoundary from '@/components/ErrorBoundary';

import Login from './pages/Login';
import { CallProvider } from '@/lib/CallContext';
import { App as CapacitorApp } from '@capacitor/app';
import { useNavigate } from 'react-router-dom';
import { scheduleIdlePrefetch } from '@/lib/prefetchEngine';

function DeepLinkListener() {
  const navigate = useNavigate();

  useEffect(() => {
    window.__bhNavigate = navigate;
    const handleNavigateHome = () => {
      React.startTransition(() => {
        navigate('/');
      });
    };
    window.addEventListener('bh_navigate_home', handleNavigateHome);

    return () => {
      window.__bhNavigate = null;
      window.removeEventListener('bh_navigate_home', handleNavigateHome);
    };
  }, [navigate]);
  
  useEffect(() => {
    const listener = CapacitorApp.addListener('appUrlOpen', data => {
      // Example data.url: 'battlehub://app/profile?openDrawer=party' or 'https://battlehubff-8dbc7.firebaseapp.com/profile'
      try {
        const url = new URL(data.url);
        let targetPath = url.pathname;
        if (targetPath.toLowerCase() === '/profile') {
          targetPath = '/Profile';
        } else if (targetPath.toLowerCase() === '/home') {
          targetPath = '/';
        }

        // Ensure we handle our custom scheme
        if (url.protocol === 'battlehub:' && url.hostname === 'app') {
          React.startTransition(() => {
            navigate(targetPath + url.search);
          });
        } else if (url.hostname === 'battlehubff-8dbc7.firebaseapp.com') {
          // Normal HTTPS deep link
          React.startTransition(() => {
            navigate(targetPath + url.search);
          });
        }
      } catch (e) {
        console.error("Deep link parsing failed", e);
      }
    });

    const handlePushAction = (e) => {
      try {
        const data = e.detail?.notification?.data;
        if (data?.type === 'chat_message' && data.chat_id) {
          React.startTransition(() => {
            navigate(`/Profile?openChat=${encodeURIComponent(data.chat_id)}`);
          });
        }
      } catch (err) {
        console.error("Push action navigation error:", err);
      }
    };

    window.addEventListener('pushNotificationActionPerformed', handlePushAction);

    return () => {
      listener.then(l => l.remove());
      window.removeEventListener('pushNotificationActionPerformed', handlePushAction);
    };
  }, [navigate]);

  return null;
}

window.setFCMToken = (token) => {
  if (token) {
    localStorage.setItem('fcm_token', token);
    window.dispatchEvent(new CustomEvent('fcmTokenReceived', { detail: token }));
  }
};

const { Pages, Layout, mainPage } = pagesConfig;
const mainPageKey = mainPage ?? Object.keys(Pages)[0];
const MainPage = mainPageKey ? Pages[mainPageKey] : <></>;

const LayoutWrapper = ({ children, currentPageName }) => {
  const location = useLocation();
  const showLayout = Layout && location.pathname !== '/auth/login';
  return showLayout ? (
    <Layout currentPageName={currentPageName}>{children}</Layout>
  ) : (
    <>{children}</>
  );
};

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, isAuthenticated, user } = useAuth();
  const location = useLocation();

  useEffect(() => {
    if (isAuthenticated) {
      scheduleIdlePrefetch();
    }
  }, [isAuthenticated]);

  // Show clean dark-mode shell skeleton while checking app public settings or auth
  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 bg-[#0b0c10] flex flex-col">
        <div className="h-14 border-b border-white/[0.06] px-4 flex items-center justify-between">
          <div className="w-8 h-8 rounded-xl bh-shimmer" />
          <div className="flex items-center gap-2.5">
            <div className="w-20 h-8 rounded-full bh-shimmer" />
            <div className="w-8 h-8 rounded-full bh-shimmer" />
          </div>
        </div>
        <div className="w-full h-44 sm:h-56 bh-shimmer" />
        <div className="px-4 pt-4 max-w-7xl w-full mx-auto space-y-4">
          <div className="h-12 rounded-xl bh-shimmer" />
          <div className="flex gap-2.5 overflow-hidden">
            {[1, 2, 3].map((i) => (
              <div key={i} className="w-40 sm:w-52 h-52 rounded-2xl border border-white/[0.05] bh-shimmer shrink-0" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Handle authentication errors
  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    }
  }

  // If not authenticated, directly render Login screen (no blank Navigate frames)
  if (!isAuthenticated) {
    return <Login />;
  }

  // If authenticated but email not verified, force render Login for verification
  if (isAuthenticated && user && !user.emailVerified && user.role !== 'admin') {
    return <Login />;
  }

  if (isAuthenticated && (user?.emailVerified || user?.role === 'admin') && location.pathname === '/auth/login') {
    return <Navigate to="/" replace />;
  }

  // Render the main app
  return (
    <LayoutWrapper currentPageName={location.pathname.replace(/^\//, '') || mainPageKey}>
      <KeepAliveManager>
        <Routes>
        <Route path="/" element={<MainPage />} />
        <Route path="/auth/login" element={<Login />} />
        <Route path="/recruit" element={<Navigate to="/Profile?drawer=recruit" replace />} />
        <Route path="/Recruit" element={<Navigate to="/Profile?drawer=recruit" replace />} />
        <Route path="/squads" element={<Navigate to="/Profile?drawer=squads" replace />} />
        <Route path="/team" element={<Navigate to="/Profile?drawer=squads" replace />} />
        {Object.entries(Pages).map(([path, Page]) => (
          <Route
            key={path}
            path={`/${path}`}
            element={<Page />}
          />
        ))}
        <Route path="*" element={<PageNotFound />} />
      </Routes>
      </KeepAliveManager>
    </LayoutWrapper>
  );
};


function App() {

  useEffect(() => {
    // Initialize Capacitor native features (Android/iOS only, silently skipped on web)
    initializeNativeFeatures();
  }, []);

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
      <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AuthProvider>
          <PresenceProvider>
            <CallProvider>
              <QueryClientProvider client={queryClientInstance}>
                <DeepLinkListener />
                <NavigationTracker />
                <ErrorBoundary>
                  <AuthenticatedApp />
                </ErrorBoundary>
                <Toaster />
                <SonnerToaster />
                <VisualEditAgent />
              </QueryClientProvider>
            </CallProvider>
          </PresenceProvider>
        </AuthProvider>
      </Router>
    </ThemeProvider>
  )
}

export default App
