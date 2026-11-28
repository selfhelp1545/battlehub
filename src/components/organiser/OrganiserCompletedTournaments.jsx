import React from 'react';

/**
 * Check if a tournament is completed based on its status and dates
 */
export function isTournamentCompleted(tournament) {
  if (!tournament) return false;
  
  const status = (tournament.status || '').toLowerCase();
  if (status === 'completed' || status === 'finished' || status === 'ended') {
    return true;
  }
  
  // Check if end_date has passed
  if (tournament.end_date) {
    const endDate = tournament.end_date?.toDate ? tournament.end_date.toDate() : new Date(tournament.end_date);
    if (endDate < new Date()) {
      return true;
    }
  }
  
  return false;
}

/**
 * OrganiserCompletedTournaments — Shows completed tournaments for organiser dashboard
 */
export default function OrganiserCompletedTournaments({ tournaments = [], user, onSelect }) {
  const completed = tournaments.filter(isTournamentCompleted);

  if (completed.length === 0) {
    return (
      <div className="text-center py-8 text-gray-500">
        <p>No completed tournaments yet.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {completed.map((t) => (
        <div
          key={t.id}
          onClick={() => onSelect?.(t)}
          className="bg-[#1a1a2e] rounded-xl p-4 cursor-pointer hover:bg-[#1a1a2e]/80 transition-colors"
        >
          <h3 className="text-white font-semibold">{t.title || t.name || 'Tournament'}</h3>
          <p className="text-gray-400 text-sm mt-1">
            {t.game || 'Game'} • {t.registrations_count || 0} teams
          </p>
          <span className="text-xs text-green-400 mt-2 inline-block">Completed ✓</span>
        </div>
      ))}
    </div>
  );
}
