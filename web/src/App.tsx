import { useState } from "react";
import { encodeFunctionData, erc20Abi, formatEther, parseEther, type Hex } from "viem";
import { vaultAbi } from "./abi";
import { connect, publicClient, TOKEN, VAULT, type Session } from "./chain";
import { countdown, phaseOf, plural, rewardStat, standInNotice, warnings } from "./format";
import { useVault } from "./useVault";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("marketing");
  const { data, error, refresh } = useVault(session?.account);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setMessage("");
    try {
      await action();
      await refresh();
    } catch (cause) {
      setMessage((cause as Error).message.slice(0, 300));
    } finally {
      setBusy("");
    }
  }

  // The public RPC is load-balanced: after one confirmation the next read can still return old state.
  const mined = (hash: Hex) => publicClient.waitForTransactionReceipt({ hash, confirmations: 2 });

  /// Calldata is built with `encodeFunctionData` at each call site, so arguments stay type-checked.
  async function send(data: Hex) {
    const hash = await session!.walletClient.sendTransaction({ to: VAULT, data });
    const receipt = await mined(hash);
    if (receipt.status !== "success") throw new Error("Transaction reverted");
  }

  const castBallot = (object: boolean) =>
    run("Sealing your ballot…", async () => {
      const s = session!;
      const id = data!.proposal!.id;
      const value = parseEther(amount);
      const allowance = await publicClient.readContract({
        address: TOKEN, abi: erc20Abi, functionName: "allowance", args: [s.account, VAULT],
      });
      if (allowance < value) {
        const hash = await s.walletClient.writeContract({
          address: TOKEN, abi: erc20Abi, functionName: "approve", args: [VAULT, value],
        });
        await mined(hash);
      }
      const enc = await s.sdk.encrypt({
        values: [{ type: "ebool", value: object }], contractAddress: VAULT, userAddress: s.account,
      });
      await send(encodeFunctionData({
        abi: vaultAbi, functionName: "castBallot", args: [id, value, enc.encryptedValues[0]!, enc.inputProof],
      }));
    });

  const publish = () =>
    run("Fetching the decryption proof…", async () => {
      const handle = data!.proposal!.blocked as Hex;
      // The relayer can lag a few seconds behind the block that closed the vote.
      let dec;
      for (let attempt = 1; ; attempt++) {
        try {
          dec = await session!.sdk.decryption.decryptPublicValues([handle]);
          break;
        } catch (cause) {
          if (attempt === 5) throw cause;
          await new Promise((resolve) => setTimeout(resolve, 5000));
        }
      }
      await send(encodeFunctionData({
        abi: vaultAbi, functionName: "finalize",
        args: [data!.proposal!.id, Boolean(dec.clearValues[handle]), dec.decryptionProof],
      }));
    });

  const p = data?.proposal ?? null;
  const phase = phaseOf(p?.state ?? 0);
  const mine = p?.voterList.find((b) => b.voter.toLowerCase() === session?.account.toLowerCase());
  const isCreator = !!data && session?.account.toLowerCase() === data.creator.toLowerCase();
  const canQueue = !!data && ["none", "allowed", "blocked", "expired"].includes(phase) && data.now >= data.nextQueueAt;
  const ended = !!p && data!.now >= p.votingEnds;
  const reward = rewardStat(phase, p?.reward ?? 0n, data?.rewardPool ?? 0n);

  return (
    <main>
      <header>
        <h1>Quiet Veto</h1>
        <p>Holders can block a team withdrawal. Each choice is sealed; only the verdict is revealed.</p>
        <button onClick={() => run("Connecting…", async () => setSession(await connect()))}>
          {session ? short(session.account) : "Connect wallet"}
        </button>
      </header>
      {standInNotice(data?.symbol) && <p className="warn">{standInNotice(data?.symbol)}</p>}
      {(error || message) && <p className="error">{message || error}</p>}
      {busy && <p className="busy">{busy}</p>}
      {!data && !error && <p>Loading vault…</p>}
      {data && (
        <section className="balances">
          <div><span>Treasury (vetoable)</span><strong>{formatEther(data.treasury)} tBNB</strong></div>
          <div><span>{reward.label}</span><strong>{formatEther(reward.value)} tBNB</strong></div>
          <div><span>Blocks at</span><strong>{data.params[0] / 100}% of supply</strong></div>
        </section>
      )}
      {p && (
        <section>
          <h2>Withdrawal #{String(p.id)}: {p.reason}</h2>
          <p>{formatEther(p.amount)} tBNB to {short(p.recipient)}</p>
          {phase === "voting" && <p className="timer">{countdown(Number(p.votingEnds - data!.now))} left to object</p>}
          {phase === "allowed" && <p className="verdict allowed">ALLOWED</p>}
          {phase === "blocked" && <p className="verdict blocked">BLOCKED</p>}
          {phase === "expired" && <p className="verdict">EXPIRED: nothing moved</p>}
          {(phase === "voting") &&
            warnings({ ballots: p.ballots, votingPeriod: data!.params[2] }).map((w) => <p key={w} className="warn">{w}</p>)}

          {phase === "voting" && session && !mine && (
            <div className="ballot">
              <label>
                Tokens to lock until voting ends (you hold {formatEther(data!.balance)})
                <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
              </label>
              <button disabled={!amount || !!busy} onClick={() => castBallot(true)}>Object</button>
              <button disabled={!amount || !!busy} onClick={() => castBallot(false)}>No objection</button>
              <p>Both choices send an identical-looking transaction and earn the same reward.</p>
            </div>
          )}
          {phase === "close" && session && <button onClick={() => run("Closing…", () => send(encodeFunctionData({ abi: vaultAbi, functionName: "close", args: [p.id] })))}>Close voting</button>}
          {phase === "proof" && session && <button onClick={publish}>Publish the verdict</button>}
          {ended && mine && !mine.unlocked && <button onClick={() => run("Unlocking…", () => send(encodeFunctionData({ abi: vaultAbi, functionName: "unlock", args: [p.id] })))}>Unlock my tokens</button>}
          {ended && mine && !mine.rewardClaimed && p.reward > 0n && <button onClick={() => run("Claiming…", () => send(encodeFunctionData({ abi: vaultAbi, functionName: "claimReward", args: [p.id] })))}>Claim my reward</button>}

          <h3>{plural(p.ballots, "sealed ballot")}</h3>
          <table>
            <thead><tr><th>Voter</th><th>Tokens locked</th><th>Choice</th></tr></thead>
            <tbody>
              {p.voterList.map((b) => (
                <tr key={b.voter}><td>{short(b.voter)}</td><td>{formatEther(b.amount)}</td><td>sealed</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {data && data.past.length > 0 && (
        <section>
          <h2>Yours to collect from earlier withdrawals</h2>
          {data.past.map((item) => (
            <p key={String(item.id)}>
              #{String(item.id)}: {formatEther(item.amount)} tokens locked{" "}
              {item.unlock && <button disabled={!!busy} onClick={() => run("Unlocking…", () => send(encodeFunctionData({ abi: vaultAbi, functionName: "unlock", args: [item.id] })))}>Unlock my tokens</button>}
              {item.claim && <button disabled={!!busy} onClick={() => run("Claiming…", () => send(encodeFunctionData({ abi: vaultAbi, functionName: "claimReward", args: [item.id] })))}>Claim my reward</button>}
            </p>
          ))}
        </section>
      )}
      {isCreator && canQueue && (
        <section>
          <h2>Team: queue a withdrawal</h2>
          <input value={reason} onChange={(e) => setReason(e.target.value)} />
          <button onClick={() => run("Queuing…", async () => {
            await send(encodeFunctionData({ abi: vaultAbi, functionName: "sync" }));
            const treasury = await publicClient.readContract({ address: VAULT, abi: vaultAbi, functionName: "treasury" });
            await send(encodeFunctionData({
              abi: vaultAbi, functionName: "queueWithdrawal", args: [session!.account, treasury / 2n, reason],
            }));
          })}>Request half the treasury</button>
        </section>
      )}
      <section className="limits">
        <h2>What stays private, and what does not</h2>
        <p>Your choice and the running count are sealed. These are not:</p>
        <ul>
          <li>Your address and how much you lock. Preparing a ballot is public even if you never send it.</li>
          <li>The verdict. If only a large holder could have caused BLOCKED, it names them.</li>
          <li>You can prove your own choice to someone else, so a briber can ask you to.</li>
          <li>The team can vote too and learn a little from each result.</li>
          <li>A holder above the threshold can block every withdrawal. A threshold set too high cannot be reached.</li>
          <li>Only BNB already in this vault is protected. Flap&apos;s admins control the token&apos;s tax machinery.</li>
          <li>Unaudited, testnet only.</li>
        </ul>
      </section>
    </main>
  );
}
