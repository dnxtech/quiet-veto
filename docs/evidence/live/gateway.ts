// Read-only: what does Zama's public Gateway chain record about a decryption?
// Usage: gateway.ts <handle> [<handle>...]
import { createPublicClient, http, type Hex } from "viem";
import { readFileSync } from "node:fs";
const gw = createPublicClient({ transport: http("https://rpc.testnet.zama.org") });
const DECRYPTION = "0x5D8BD78e2ea6bbE41f26dFe9fdaEAa349e077478";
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
console.log("gateway chain id", await gw.getChainId(), "decryption logs scanned", logs.length);
for (const handle of process.argv.slice(2)) {
  const needle = handle.slice(2).toLowerCase();
  const hits = logs.filter((l) => (l.data + l.topics.join("")).toLowerCase().includes(needle));
  console.log(`\nhandle ${handle}: ${hits.length} log(s)`);
  for (const l of hits) {
    const id = l.topics[1] as Hex | undefined;
    const tx = await gw.getTransaction({ hash: l.transactionHash });
    const related = logs.filter((x) => x.topics[1] === id);
    const blob = (tx.input + related.map((x) => x.data + x.topics.join("")).join("")).toLowerCase();
    console.log(` request tx ${l.transactionHash}`);
    console.log(` sent by ${tx.from} (ours: ${mine.includes(tx.from.slice(2).toLowerCase())})`);
    console.log(` events sharing the request id: ${related.length}, distinct topic0: ${new Set(related.map((x) => x.topics[0])).size}`);
    console.log(` any of our addresses anywhere in them: ${mine.some((a) => blob.includes(a))}`);
    const response = related.filter((x) => x.transactionHash !== l.transactionHash);
    const clear = response.map((x) => x.data).join("").toLowerCase();
    console.log(` response events carry the cleartext word 0x..00: ${clear.includes("0".repeat(64))} 0x..01: ${clear.includes("0".repeat(63) + "1")}`);
    if (response.length) console.log(` last response event data: ${response.at(-1)!.data.slice(0, 600)}`);
  }
}
