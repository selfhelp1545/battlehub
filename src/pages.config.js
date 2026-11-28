import React from 'react';
/**
 * pages.config.js - Page routing configuration
 * 
 * This file is AUTO-GENERATED. Do not add imports or modify PAGES manually.
 * Pages are auto-registered when you create files in the ./pages/ folder.
 * 
 * THE ONLY EDITABLE VALUE: mainPage
 * This controls which page is the landing page (shown when users visit the app).
 * 
 * Example file structure:
 * 
 *   const HomePage = React.lazy(() => import('./pages/HomePage'));
 *   const Dashboard = React.lazy(() => import('./pages/Dashboard'));
 *   const Settings = React.lazy(() => import('./pages/Settings'));
 *   
 *   export const PAGES = {
 *       "HomePage": HomePage,
 *       "Dashboard": Dashboard,
 *       "Settings": Settings,
 *   }
 *   
 *   export const pagesConfig = {
 *       mainPage: "HomePage",
 *       Pages: PAGES,
 *   };
 * 
 * Example with Layout (wraps all pages):
 *
 *    *   const Settings = React.lazy(() => import('./pages/Settings'));
 *   import __Layout from './Layout.jsx';
 *
 *   export const PAGES = {
 *       "Home": Home,
 *       "Settings": Settings,
 *   }
 *
 *   export const pagesConfig = {
 *       mainPage: "Home",
 *       Pages: PAGES,
 *       Layout: __Layout,
 *   };
 *
 * To change the main page from HomePage to Dashboard, use find_replace:
 *   Old: mainPage: "HomePage",
 *   New: mainPage: "Dashboard",
 *
 * The mainPage value must match a key in the PAGES object exactly.
 */
const Home = React.lazy(() => import('./pages/Home'));
const Login = React.lazy(() => import('./pages/Login'));
const AboutUs = React.lazy(() => import('./pages/AboutUs'));
const AdminDashboard = React.lazy(() => import('./pages/AdminDashboard'));
const CreateTournament = React.lazy(() => import('./pages/CreateTournament'));
const EarnDiamonds = React.lazy(() => import('./pages/EarnDiamonds'));
const FAQs = React.lazy(() => import('./pages/FAQs'));
const Community = React.lazy(() => import('./pages/Community'));
const Leaderboard = React.lazy(() => import('./pages/Leaderboard'));
const MatchDetail = React.lazy(() => import('./pages/MatchDetail'));
const Menu = React.lazy(() => import('./pages/Menu'));
const MyTournaments = React.lazy(() => import('./pages/MyTournaments'));
const NoticeDetail = React.lazy(() => import('./pages/NoticeDetail'));
const Notices = React.lazy(() => import('./pages/Notices'));
const PastTournamentDetail = React.lazy(() => import('./pages/PastTournamentDetail'));
const PastTournaments = React.lazy(() => import('./pages/PastTournaments'));
const PlayerProfile = React.lazy(() => import('./pages/PlayerProfile'));
const PrivacyPolicy = React.lazy(() => import('./pages/PrivacyPolicy'));
const LegalPolicies = React.lazy(() => import('./pages/LegalPolicies'));
const Profile = React.lazy(() => import('./pages/Profile'));
const Ratings = React.lazy(() => import('./pages/Ratings'));
const Referrals = React.lazy(() => import('./pages/Referrals'));
const RefundPolicy = React.lazy(() => import('./pages/RefundPolicy'));
const FairPlayPolicy = React.lazy(() => import('./pages/FairPlayPolicy'));
const Rules = React.lazy(() => import('./pages/Rules'));
const ShareApp = React.lazy(() => import('./pages/ShareApp'));
const Support = React.lazy(() => import('./pages/Support'));
const TermsConditions = React.lazy(() => import('./pages/TermsConditions'));
const TeamProfile = React.lazy(() => import('./pages/TeamProfile'));
const TournamentDetail = React.lazy(() => import('./pages/TournamentDetail'));
const Tournaments = React.lazy(() => import('./pages/Tournaments'));
import { IS_PLAYSTORE } from '@/config/appFlavor';
const Wallet = React.lazy(() => IS_PLAYSTORE ? import('./pages/WalletPlayStore') : import('./pages/Wallet'));
const JourneyHistory = React.lazy(() => import('./pages/JourneyHistory'));
const MediaFeed = React.lazy(() => import('./pages/MediaFeed'));
const ResetPassword = React.lazy(() => import('./pages/ResetPassword'));
const SellerDashboard = React.lazy(() => import('./pages/SellerDashboard'));
const OrganiserDashboard = React.lazy(() => import('./pages/OrganiserDashboard'));
import __Layout from './Layout.jsx';

export const PAGES = {
    "AboutUs": AboutUs,
    "AdminDashboard": AdminDashboard,
    "CreateTournament": CreateTournament,
    "EarnDiamonds": EarnDiamonds,
    "FAQs": FAQs,
    "Community": Community,
    "Home": Home,
    "Leaderboard": Leaderboard,
    "MatchDetail": MatchDetail,
    "Menu": Menu,
    "MyTournaments": MyTournaments,
    "NoticeDetail": NoticeDetail,
    "Notices": Notices,
    "PastTournamentDetail": PastTournamentDetail,
    "PastTournaments": PastTournaments,
    "PlayerProfile": PlayerProfile,
    "PrivacyPolicy": PrivacyPolicy,
    "LegalPolicies": LegalPolicies,
    "Profile": Profile,
    "Ratings": Ratings,
    "Referrals": Referrals,
    "RefundPolicy": RefundPolicy,
    "FairPlayPolicy": FairPlayPolicy,
    "Rules": Rules,
    "ShareApp": ShareApp,
    "Support": Support,
    "TermsConditions": TermsConditions,
    "TeamProfile": TeamProfile,
    "TournamentDetail": TournamentDetail,
    "Tournaments": Tournaments,
    "Wallet": Wallet,
    "JourneyHistory": JourneyHistory,
    "MediaFeed": MediaFeed,
    "ResetPassword": ResetPassword,
    "seller": SellerDashboard,
    "OrganiserDashboard": OrganiserDashboard,
}

export const pagesConfig = {
    mainPage: "Home",
    Pages: PAGES,
    Layout: __Layout,
};