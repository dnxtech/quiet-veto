import { describe, expect, it } from "vitest";
import { countdown, due, phaseOf, rewardStat, standInNotice, warnings } from "./format";

describe("format", () => {
  it("names every vault state", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(phaseOf)).toEqual(
      ["none", "voting", "close", "proof", "allowed", "blocked", "expired"],
    );
  });
  it("warns about thin turnout and demo windows", () => {
    expect(warnings({ ballots: 2, votingPeriod: 600 })).toEqual([
      "Only 2 ballots so far: a BLOCKED result may point at you.",
      "Demo setting: holders have less than 48 hours to object.",
    ]);
    expect(warnings({ ballots: 3, votingPeriod: 259_200 })).toEqual([]);
    expect(warnings({ ballots: 1, votingPeriod: 259_200 })).toEqual([
      "Only 1 ballot so far: a BLOCKED result may point at you.",
    ]);
  });
  it("says when the vault holds a stand-in token, not a Flap launch", () => {
    expect(standInNotice("STANDIN")).toBe(
      "Demo token: a stand-in, not launched through Flap. It has no trading tax, so the treasury is funded by hand.",
    );
    expect(standInNotice("QVETO")).toBeNull();
    expect(standInNotice(undefined)).toBeNull();
  });
  it("shows the pot for this vote while it is open, then only what waits for the next", () => {
    for (const phase of ["voting", "close", "proof"] as const) {
      expect(rewardStat(phase, 100n, 0n)).toEqual({ label: "Reward for this vote", value: 100n });
    }
    // Once a vote is over its pot is paid out or being claimed, so it is no longer on offer.
    for (const phase of ["none", "allowed", "blocked", "expired"] as const) {
      expect(rewardStat(phase, 100n, 7n)).toEqual({ label: "Reward for the next vote", value: 7n });
    }
  });
  it("formats a countdown", () => {
    expect(countdown(3725)).toBe("1h 02m 05s");
    expect(countdown(-1)).toBe("0h 00m 00s");
  });
  it("says what a voter still has to collect", () => {
    const fresh = { amount: 5n, unlocked: false, rewardClaimed: false };
    expect(due(fresh, 9n)).toEqual({ unlock: true, claim: true });
    expect(due(fresh, 0n)).toEqual({ unlock: true, claim: false });
    expect(due({ ...fresh, unlocked: true, rewardClaimed: true }, 9n)).toEqual({ unlock: false, claim: false });
    expect(due({ ...fresh, amount: 0n }, 9n)).toEqual({ unlock: false, claim: false });
  });
});
