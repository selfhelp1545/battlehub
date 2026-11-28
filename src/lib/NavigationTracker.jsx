import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { pagesConfig } from '@/pages.config';
import { setBackNavigationContext } from '@/lib/backNavigation';
import { isNative } from '@/lib/nativeBridge';

export default function NavigationTracker() {
    const location = useLocation();
    const navigate = useNavigate();
    const { isAuthenticated } = useAuth();
    const { Pages, mainPage } = pagesConfig;
    const mainPageKey = mainPage ?? Object.keys(Pages)[0];

    // Keep centralized back navigation coordinator synced with router state
    useEffect(() => {
        setBackNavigationContext({
            navigate,
            pathname: location.pathname,
            isNative: Boolean(isNative),
        });
    }, [navigate, location.pathname, location.search]);

    // Scroll to top on every route change
    useEffect(() => {
        if ('scrollRestoration' in window.history) {
            window.history.scrollRestoration = 'manual';
        }
        
        // Immediate reset
        window.scrollTo(0, 0);
        if (document.documentElement) document.documentElement.scrollTop = 0;
        if (document.body) document.body.scrollTop = 0;

        // Double check on next frame and short timeout for async page content renders
        const rafId = requestAnimationFrame(() => {
            window.scrollTo(0, 0);
            if (document.documentElement) document.documentElement.scrollTop = 0;
            if (document.body) document.body.scrollTop = 0;
        });

        const timerId = setTimeout(() => {
            window.scrollTo(0, 0);
            if (document.documentElement) document.documentElement.scrollTop = 0;
            if (document.body) document.body.scrollTop = 0;
        }, 50);

        return () => {
            cancelAnimationFrame(rafId);
            clearTimeout(timerId);
        };
    }, [location.pathname, location.search]);

    // Post navigation changes to parent window
    useEffect(() => {
        window.parent?.postMessage({
            type: "app_changed_url",
            url: window.location.href
        }, '*');
    }, [location]);

    // Track active page navigation cleanly
    useEffect(() => {
        const pathname = location.pathname;
        let pageName;
        
        if (pathname === '/' || pathname === '') {
            pageName = mainPageKey;
        } else {
            const pathSegment = pathname.replace(/^\//, '').split('/')[0];
            const pageKeys = Object.keys(Pages);
            const matchedKey = pageKeys.find(
                key => key.toLowerCase() === pathSegment.toLowerCase()
            );
            pageName = matchedKey || null;
        }
        void (isAuthenticated && pageName);
    }, [location, isAuthenticated, Pages, mainPageKey]);

    return null;
}