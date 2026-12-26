// Bypasses the SDK's client-side check: ask Zama's relayer directly for a private handle.
import { readFileSync } from "node:fs";
import { parseAbi, type Hex } from "viem";
import { clients, env } from "./lib";
const c = clients(env("DEPLOYER_PK") as Hex);
const state = JSON.parse(readFileSync("state.json", "utf8"));
const URL_ = "https://relayer.testnet.zama.org/v2/public-decrypt";
const ACL = "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36";
const acl = parseAbi(["function isAllowedForDecryption(bytes32) view returns (bool)"]);
const v = state.vaults.blocked;
const targets: [string, Hex][] = [
  ["CONTROL public handle (smoke probe)", state.smoke.handle],
  ["running tally (blocked vault)", v.tallyHandle],
  ["holder 1 ballot (blocked vault)", v.ballots[0].handle],
  ["holder 2 ballot (blocked vault)", v.ballots[1].handle],
];
for (const [label, handle] of targets) {
  const allowed = await c.publicClient.readContract({ address: ACL, abi: acl, functionName: "isAllowedForDecryption", args: [handle] });
  const post = await fetch(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ciphertextHandles: [handle], extraData: "0x00" }) });
  let status = post.status;
  let body: any = await post.json().catch(() => ({}));
  const jobId = body?.result?.jobId;
  for (let i = 0; jobId && i < 20; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    const get = await fetch(`${URL_}/${jobId}`);
    status = get.status;
    body = await get.json().catch(() => ({}));
    if (body?.status !== "queued") break;
  }
  const out = body?.result?.decryptedValue ? `REVEALED value ${body.result.decryptedValue}` : JSON.stringify(body?.error ?? body).slice(0, 260);
  console.log(`${label} | ACL public=${allowed} | POST ${post.status} final ${status} | ${out}`);
}
process.exit(0);
