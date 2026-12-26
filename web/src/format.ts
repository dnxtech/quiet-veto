const PHASES = ["none", "voting", "close", "proof", "allowed", "blocked", "expired"] as const;
export type Phase = (typeof PHASES)[number];

export function phaseOf(state: number): Phase {
  return PHASES[state] ?? "none";
}

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function warnings(input: { ballots: number; votingPeriod: number }): string[] {
  const out: string[] = [];
  if (input.ballots < 3) {
    out.push(`Only ${plural(input.ballots, "ballot")} so far: a BLOCKED result may point at you.`);
  }
  if (input.votingPeriod < 48 * 3600) {
    out.push("Demo setting: holders have less than 48 hours to object.");
  }
  return out;
}

/** The demo token deployed by `StandInDeployer` has this symbol; a Flap launch has its own. */
export function standInNotice(symbol: string | undefined): string | null {
  return symbol === "STANDIN"
    ? "Demo token: a stand-in, not launched through Flap. It has no trading tax, so the treasury is funded by hand."
    : null;
}

/** A vote's own pot is on offer only while it is open; afterwards, show what has built up for the next one. */
export function rewardStat(phase: Phase, proposalReward: bigint, rewardPool: bigint) {
  return ["voting", "close", "proof"].includes(phase)
    ? { label: "Reward for this vote", value: proposalReward }
    : { label: "Reward for the next vote", value: rewardPool };
}

export function countdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}h ${pad(Math.floor((s % 3600) / 60))}m ${pad(s % 60)}s`;
}

/** What a voter can still take back from a proposal whose voting has ended. */
export function due(
  ballot: { amount: bigint; unlocked: boolean; rewardClaimed: boolean },
  reward: bigint,
): { unlock: boolean; claim: boolean } {
  const voted = ballot.amount > 0n;
  return { unlock: voted && !ballot.unlocked, claim: voted && !ballot.rewardClaimed && reward > 0n };
}
