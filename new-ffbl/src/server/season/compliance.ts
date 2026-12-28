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

/** The over-cap email's words: a warning before the compliance date, or a reminder after it. */
export function overCapNotice(input: { teamName: string; count: number; cap: number; afterCompliance: boolean }) {
  const { teamName, count, cap, afterCompliance } = input;
  const over = count - cap;
  const players = over === 1 ? 'player' : 'players';
  return {
    subject: `${teamName} is over the ${cap}-player roster cap`,
    problem: `${teamName} has ${count} players, ${over} over the offseason cap of ${cap}.`,
    action: afterCompliance
      ? `The compliance date has passed. Drop or trade ${over} ${players} to get to ${cap} or fewer.`
      : `Drop or trade ${over} ${players} before the compliance date.`,
  };
}
