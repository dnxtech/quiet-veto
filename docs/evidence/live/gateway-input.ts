// Read-only: what does Zama's public Gateway chain record about a decryption?
// Usage: gateway.ts <handle> [<handle>...]
import { createPublicClient, http, type Hex } from "viem";
import { readFileSync } from "node:fs";
const gw = createPublicClient({ transport: http("https://rpc.testnet.zama.org") });
const DECRYPTION = "0x483b9dE06E4E4C7D35CCf5837A1668487406D955"; // InputVerification
const state = JSON.parse(readFileSync("state.json", "utf8"));
const mine = [...new Set<string>(state.txs.map((t: any) => t.from.slice(2).toLowerCase()))];
const head = await gw.getBlock();
const since = Number(process.env.SINCE);
/** First block at or after a timestamp. */
async function blockAt(ts: number): Promise<bigint> {
  let lo = head.number! - 2_000_000n;
  let hi = head.number!;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    if (Number((await gw.getBlock({ blockNumber: mid })).timestamp) < ts) lo = mid + 1n;
    else hi = mid;
  }
  return lo;
}
const start = await blockAt(since);
const stop = await blockAt(since + Number(process.env.WINDOW ?? "180"));
console.log("scanning gateway blocks", start, "to", stop);
const logs: any[] = [];
const SPAN = 100n;
for (let from = start; from <= stop && from <= head.number!; from += SPAN) {
  const to = from + SPAN - 1n;
  logs.push(...(await gw.getLogs({ address: DECRYPTION, fromBlock: from, toBlock: to > head.number! ? head.number! : to })));
}
console.log("gateway chain id", await gw.getChainId(), "input verification logs scanned", logs.length);
const holders = [...new Set<string>(state.txs.filter((x: any) => x.label.includes("castBallot")).map((x: any) => x.from.slice(2).toLowerCase()))];
for (const [name, v] of Object.entries<any>(state.vaults)) {
  const vault = v.address.slice(2).toLowerCase();
  for (const [i, holder] of holders.entries()) {
    const both = logs.filter((l) => { const d = (l.data + l.topics.join("")).toLowerCase(); return d.includes(vault) && d.includes(holder); });
    console.log(`${name} vault + holder ${i + 1} address in the same event: ${both.length}` + (both.length ? ` (tx ${both[0].transactionHash})` : ""));
  }
}
const all = logs.map((l) => (l.data + l.topics.join("")).toLowerCase()).join("");
const ballotHandles = Object.values<any>(state.vaults).flatMap((v) => v.ballots.map((b: any) => b.handle.slice(2).toLowerCase()));
console.log("ballot handles appearing in these events:", ballotHandles.filter((h) => all.includes(h)).length, "of", ballotHandles.length);
