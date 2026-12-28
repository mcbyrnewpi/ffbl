// The offseason roster check (step 5b.3): at the compliance date every team must carry no more
// than LeagueSettings.offseasonRosterCap players. Everyone on the team counts, whatever his level
// or list, except retired players and the team's own Hall of Famers. Retired players still on a
// roster are listed so the commissioner can see them (PLAN RH4). Pure: loading is in phase.ts.

export type CompliancePlayer = { id: string; name: string; status: string };
export type ComplianceTeam = { id: string; name: string; players: CompliancePlayer[]; hallOfFameIds: string[] };

export type ComplianceRow = {
  teamId: string;
  teamName: string;
  count: number;
  /** How many players over the cap; 0 when legal. */
  over: number;
  retiredRostered: string[];
};

export function complianceReport(teams: ComplianceTeam[], cap: number): ComplianceRow[] {
  return teams
    .map((team) => {
      const hof = new Set(team.hallOfFameIds);
      const counted = team.players.filter((p) => p.status !== 'RETIRED' && !hof.has(p.id));
      const retiredRostered = team.players.filter((p) => p.status === 'RETIRED' && !hof.has(p.id)).map((p) => p.name);
      return { teamId: team.id, teamName: team.name, count: counted.length, over: Math.max(0, counted.length - cap), retiredRostered };
    })
    .sort((a, b) => b.over - a.over || a.teamName.localeCompare(b.teamName));
}
