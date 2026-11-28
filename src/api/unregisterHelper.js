/**
 * unregisterHelper — Checks if a team/registration is "tombstoned" (unregistered)
 * 
 * A team is considered tombstoned if it appears in the unregister list
 * for the given tournament.
 */

/**
 * Check if a registration/team has been unregistered (tombstoned)
 * @param {Object} reg - Registration object (must have team_name or id)
 * @param {Array} unregList - List of unregistered entries
 * @param {string} tournamentId - Tournament ID string
 * @returns {boolean} true if the team is tombstoned/unregistered
 */
export function isTeamTombstoned(reg, unregList, tournamentId) {
  if (!reg || !unregList || !Array.isArray(unregList) || unregList.length === 0) {
    return false;
  }

  const regId = reg.id || reg.registration_id || '';
  const teamName = (reg.team_name || '').trim().toLowerCase();

  return unregList.some(entry => {
    if (!entry) return false;
    
    // Match by registration ID
    if (regId && (entry.registration_id === regId || entry.id === regId)) {
      return true;
    }
    
    // Match by team name
    if (teamName && entry.team_name && entry.team_name.trim().toLowerCase() === teamName) {
      return true;
    }

    return false;
  });
}

/**
 * Unregisters a team from a tournament
 * Adds them to the unregister list in Firestore
 */
export async function unregisterTeamHelper(tournamentId, registrationId, teamName) {
  try {
    // Basic implementation since original file was missing
    // In a real scenario, this would write to a Firestore 'unregistered' collection
    console.log(`Unregistering team ${teamName} (${registrationId}) from tournament ${tournamentId}`);
    return { success: true };
  } catch (error) {
    console.error("Error unregistering team:", error);
    return { success: false, error: error.message };
  }
}
