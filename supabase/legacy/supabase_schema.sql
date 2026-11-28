-- BATTLEHUB 3.0 PostgreSQL Schema (Supabase)

-- 1. Users Table
CREATE TABLE public.users (
    id UUID DEFAULT auth.uid() PRIMARY KEY,
    firebase_uid VARCHAR UNIQUE, -- Purane Firebase users ko link karne ke liye
    display_name VARCHAR NOT NULL,
    email VARCHAR UNIQUE,
    phone VARCHAR UNIQUE,
    avatar_url TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Wallets Table (100% Secure Financial Data)
CREATE TABLE public.wallets (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    user_id UUID REFERENCES public.users(id) ON DELETE CASCADE UNIQUE NOT NULL,
    balance DECIMAL(10, 2) DEFAULT 0.00 NOT NULL,
    bonus_balance DECIMAL(10, 2) DEFAULT 0.00 NOT NULL,
    last_updated TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 3. Tournaments Table
CREATE TABLE public.tournaments (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    title VARCHAR NOT NULL,
    game_name VARCHAR NOT NULL,
    entry_fee DECIMAL(10, 2) DEFAULT 0.00,
    prize_pool DECIMAL(10, 2) DEFAULT 0.00,
    total_slots INT NOT NULL,
    filled_slots INT DEFAULT 0,
    status VARCHAR DEFAULT 'upcoming', -- upcoming, live, completed
    start_time TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 4. Tournament Registrations (Slots)
CREATE TABLE public.tournament_registrations (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    tournament_id UUID REFERENCES public.tournaments(id) ON DELETE CASCADE,
    user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
    in_game_name VARCHAR NOT NULL,
    registered_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    UNIQUE(tournament_id, user_id) -- Ek user ek tournament me do baar nahi aa sakta
);

-- 5. Chat History Table (Async Storage)
CREATE TABLE public.chat_messages (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    sender_id UUID REFERENCES public.users(id),
    room_id VARCHAR NOT NULL,
    content TEXT NOT NULL,
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);
