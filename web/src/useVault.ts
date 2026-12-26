import { useCallback, useEffect, useState } from "react";
import { erc20Abi, type Address } from "viem";
import { vaultAbi } from "./abi";
import { publicClient, TOKEN, VAULT } from "./chain";
import { due } from "./format";

async function load(account?: Address) {
  const vault = { address: VAULT, abi: vaultAbi } as const;
  const [creator, params, treasury, rewardPool, count, nextQueueAt, block] = await Promise.all([
    publicClient.readContract({ ...vault, functionName: "creator" }),
    publicClient.readContract({ ...vault, functionName: "params" }),
    publicClient.readContract({ ...vault, functionName: "treasury" }),
    publicClient.readContract({ ...vault, functionName: "rewardPool" }),
    publicClient.readContract({ ...vault, functionName: "proposalCount" }),
    publicClient.readContract({ ...vault, functionName: "nextQueueAt" }),
    publicClient.getBlock(),
  ]);
  let proposal = null;
  if (count > 0n) {
    const [data, state, voters] = await Promise.all([
      publicClient.readContract({ ...vault, functionName: "proposal", args: [count] }),
      publicClient.readContract({ ...vault, functionName: "state", args: [count] }),
      publicClient.readContract({ ...vault, functionName: "votersOf", args: [count] }),
    ]);
    const ballots = await Promise.all(
      voters.map(async (voter) => ({
        voter,
        ...(await publicClient.readContract({ ...vault, functionName: "ballotOf", args: [count, voter] })),
      })),
    );
    proposal = { id: count, state, ...data, voterList: ballots };
  }
  // Tokens and rewards left in earlier proposals. Those have all ended: a new one cannot start before that.
  const past: { id: bigint; amount: bigint; unlock: boolean; claim: boolean }[] = [];
  if (account) {
    for (let id = 1n; id < count; id++) {
      const [ballot, { reward }] = await Promise.all([
        publicClient.readContract({ ...vault, functionName: "ballotOf", args: [id, account] }),
        publicClient.readContract({ ...vault, functionName: "proposal", args: [id] }),
      ]);
      const owed = due(ballot, reward);
      if (owed.unlock || owed.claim) past.push({ id, amount: ballot.amount, ...owed });
    }
  }
  const symbol = await publicClient.readContract({ address: TOKEN, abi: erc20Abi, functionName: "symbol" });
  const balance = account
    ? await publicClient.readContract({ address: TOKEN, abi: erc20Abi, functionName: "balanceOf", args: [account] })
    : 0n;
  return { creator, params, treasury, rewardPool, nextQueueAt, now: block.timestamp, proposal, past, balance, symbol };
}

export type VaultView = Awaited<ReturnType<typeof load>>;

export function useVault(account?: Address) {
  const [data, setData] = useState<VaultView | null>(null);
  const [error, setError] = useState<string>("");
  const refresh = useCallback(async () => {
    try {
      setData(await load(account));
      setError("");
    } catch (cause) {
      setError((cause as Error).message);
    }
  }, [account]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 6000);
    return () => clearInterval(timer);
  }, [refresh]);
  return { data, error, refresh };
}
