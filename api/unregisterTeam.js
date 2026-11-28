import { supabaseAdmin } from './supabaseAdmin.js';
import { applyCors, requireSupabaseUser } from './_authGuard.js';

export default async function handler(req, res) {
  applyCors(req, res, { methods: 'OPTIONS,POST' });

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const caller = await requireSupabaseUser(req, res);
  if (!caller) return;

  const { registrationId, tournamentId, leaderboardId, newTeamCount } = req.body || {};

  try {
    const isAdmin = caller.profile?.role === 'admin' || caller.authUser?.app_metadata?.role === 'admin';
    const callerIds = new Set(
      [caller.authUser?.id, caller.profile?.id, caller.profile?.auth_id].filter(Boolean).map(String)
    );

    if (tournamentId && !isAdmin) {
      const { data: tourney } = await supabaseAdmin
        .from('tournaments')
        .select('id, organiser_id, created_by')
        .eq('id', tournamentId)
        .maybeSingle();
      if (tourney && (callerIds.has(String(tourney.organiser_id)) || callerIds.has(String(tourney.created_by)))) {
        // Organiser of the tournament is authorized
      } else if (registrationId) {
        const { data: reg } = await supabaseAdmin
          .from('registrations')
          .select('id, leader_id, user_id')
          .eq('id', registrationId)
          .maybeSingle();
        if (reg && !callerIds.has(String(reg.leader_id)) && !callerIds.has(String(reg.user_id))) {
          return res.status(403).json({ error: 'Unauthorized: Only team leader, tournament organiser, or admin can unregister.' });
        }
      } else {
        return res.status(403).json({ error: 'Unauthorized unregister request.' });
      }
    }

    if (registrationId) {
      try {
        await supabaseAdmin.from('registrations').update({ status: 'Cancelled', is_cancelled: true, cancelled_at: new Date().toISOString() }).eq('id', registrationId);
        await supabaseAdmin.from('registrations').delete().eq('id', registrationId);
      } catch (e) {
        console.warn('Registration delete warn:', e.message);
      }
    }

    if (leaderboardId) {
      try {
        await supabaseAdmin.from('tournament_leaderboards').delete().eq('id', leaderboardId);
      } catch (e) {
        console.warn('Leaderboard delete warn:', e.message);
      }
    }

    if (tournamentId) {
      try {
        if (newTeamCount !== undefined && newTeamCount !== null && !isNaN(Number(newTeamCount))) {
          await supabaseAdmin.from('tournaments').update({ current_teams: Math.max(0, Number(newTeamCount)) }).eq('id', tournamentId);
        } else {
          const { data: tData } = await supabaseAdmin.from('tournaments').select('current_teams').eq('id', tournamentId).single();
          if (tData) {
            await supabaseAdmin.from('tournaments').update({ current_teams: Math.max(0, (tData.current_teams || 1) - 1) }).eq('id', tournamentId);
          }
        }
      } catch (e) {
        console.warn('Tournament decrement warn:', e.message);
      }
    }

    return res.status(200).json({ success: true, message: 'Unregistered successfully' });
  } catch (error) {
    console.error('Error in unregisterTeam:', error);
    return res.status(500).json({ error: error.message || 'Server error' });
  }
}
