// Throwaway live check on BSC testnet. Usage: live.ts smoke | setup | resolve
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { erc20Abi, formatEther, parseEther, parseEventLogs, type Abi, type Address, type Hex } from "viem";
import { generatePrivateKey } from "viem/accounts";
import { clients, env, retry, send, type Clients } from "./lib";

const load = (p: string) => JSON.parse(readFileSync(new URL(`../contracts/out/${p}.json`, import.meta.url), "utf8"));
const art = {
  probe: load("FheProbe.sol/FheProbe"),
  factory: load("QuietVetoFactory.sol/QuietVetoFactory"),
  vault: load("QuietVetoVault.sol/QuietVetoVault"),
  token: load("Harness.sol/CheckToken"),
  harness: load("Harness.sol/CloneHarness"),
};
const vaultAbi = art.vault.abi as Abi;
const STATE = "state.json";
const state: any = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { txs: [] };
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2), { mode: 0o600 });

const me = clients(env("DEPLOYER_PK") as Hex);
const pc = me.publicClient;
if ((await pc.getChainId()) !== 97) throw new Error("testnet only");

async function note(label: string, hash: Hex) {
  const r = await pc.getTransactionReceipt({ hash });
  state.txs.push({ label, hash, from: r.from, gasUsed: r.gasUsed.toString(), fee: (r.gasUsed * r.effectiveGasPrice).toString() });
  save();
  return r;
}
async function call(label: string, c: Clients, address: Address, abi: Abi, fn: string, args: unknown[] = []) {
  const hash = await send(c, address, abi, fn, args);
  return note(label, hash);
}
async function deploy(label: string, a: any): Promise<Address> {
  const hash = await me.walletClient.deployContract({ abi: a.abi, bytecode: a.bytecode.object });
  await pc.waitForTransactionReceipt({ hash });
  const r = await note(label, hash);
  if (r.status !== "success" || !r.contractAddress) throw new Error(`${label} did not deploy`);
  console.log(label, r.contractAddress);
  return r.contractAddress;
}
async function transferBnb(label: string, to: Address, value: bigint) {
  const hash = await me.walletClient.sendTransaction({ to, value });
  await pc.waitForTransactionReceipt({ hash });
  await note(label, hash);
}
const read = (vault: Address, fn: string, args: unknown[] = []) =>
  pc.readContract({ address: vault, abi: vaultAbi, functionName: fn, args }) as Promise<any>;

/** The relayer must refuse to reveal this handle. */
async function mustRefuse(label: string, handle: Hex) {
  try {
    const r = await me.sdk.decryption.decryptPublicValues([handle]);
    console.log(`PRIVACY FAIL: ${label} was decrypted:`, String(r.clearValues[handle]));
    state.privacy.push({ label, handle, refused: false });
  } catch (e) {
    const msg = String((e as Error).message).split("\n")[0]!.slice(0, 200);
    console.log(`refused as expected: ${label}: ${msg}`);
    state.privacy.push({ label, handle, refused: true, error: msg });
  }
  save();
}

async function decrypt(handle: Hex) {
  const t = Date.now();
  const dec = await retry(() => me.sdk.decryption.decryptPublicValues([handle]), 30, 6000);
  return { dec, value: Boolean(dec.clearValues[handle]), ms: Date.now() - t };
}

const phase = process.argv[2];

if (phase === "smoke") {
  const probe = (state.probe ??= await deploy("deploy FheProbe", art.probe));
  let t = Date.now();
  const enc = await me.sdk.encrypt({ values: [{ type: "ebool", value: true }], contractAddress: probe, userAddress: me.account.address });
  console.log("encrypt ms", Date.now() - t);
  await call("probe.submit", me, probe, art.probe.abi, "submit", [enc.encryptedValues[0], enc.inputProof]);
  const handle = (await pc.readContract({ address: probe, abi: art.probe.abi, functionName: "result" })) as Hex;
  const { dec, value, ms } = await decrypt(handle);
  console.log("public decrypt ms", ms, "value", value);
  await call("probe.finalize", me, probe, art.probe.abi, "finalize", [value, dec.decryptionProof]);
  const cleared = await pc.readContract({ address: probe, abi: art.probe.abi, functionName: "cleared" });
  if (cleared !== true) throw new Error("SMOKE FAIL");
  state.smoke = { handle, ms };
  save();
  console.log("SMOKE PASS");
}

if (phase === "setup") {
  state.privacy ??= [];
  state.keys ??= [generatePrivateKey(), generatePrivateKey()];
  save();
  const holders = state.keys.map((k: Hex) => clients(k));
  state.factory ??= await deploy("deploy QuietVetoFactory (+ vault implementation)", art.factory);
  const impl = await pc.readContract({ address: state.factory, abi: art.factory.abi, functionName: "implementation" });
  state.harness ??= await deploy("deploy CloneHarness", art.harness);
  state.token ??= await deploy("deploy CheckToken", art.token);
  save();
  state.vaults ??= {};
  for (const name of ["blocked", "allowed"]) {
    if (state.vaults[name]) continue;
    const r = await call(`make vault (${name})`, me, state.harness, art.harness.abi, "make",
      [impl, state.token, me.account.address, { thresholdBps: 500, rewardBps: 1000, votingPeriod: 600 }]);
    const [made] = parseEventLogs({ abi: art.harness.abi as Abi, logs: r.logs, eventName: "Made" }) as any[];
    state.vaults[name] = { address: made.args.vault };
    save();
  }
  for (const [i, h] of holders.entries()) {
    await transferBnb(`fund holder ${i + 1}`, h.account.address, parseEther("0.0006"));
    await call(`give holder ${i + 1} tokens`, me, state.token, erc20Abi, "transfer",
      [h.account.address, parseEther(i === 0 ? "120000" : "20000")]);
  }
  for (const [name, v] of Object.entries<any>(state.vaults)) {
    await transferBnb(`revenue into ${name} vault`, v.address, parseEther("0.001"));
    await call(`sync (${name})`, me, v.address, vaultAbi, "sync");
    const amount = (await read(v.address, "treasury")) / 2n;
    await call(`queueWithdrawal (${name})`, me, v.address, vaultAbi, "queueWithdrawal", [me.account.address, amount, "live check"]);
    v.amount = amount.toString();
    save();
    // blocked: 6% objects, 1% approves. allowed: 6% approves, 1% objects (below the 5% threshold).
    const choices = name === "blocked" ? [true, false] : [false, true];
    v.ballots = [];
    for (const [i, h] of holders.entries()) {
      const enc = await h.sdk.encrypt({ values: [{ type: "ebool", value: choices[i]! }], contractAddress: v.address, userAddress: h.account.address });
      await call(`holder ${i + 1} approve (${name})`, h, state.token, erc20Abi, "approve", [v.address, 2n ** 256n - 1n]);
      const r = await call(`holder ${i + 1} castBallot (${name})`, h, v.address, vaultAbi, "castBallot",
        [1n, parseEther(i === 0 ? "60000" : "10000"), enc.encryptedValues[0], enc.inputProof]);
      v.ballots.push({ holder: i + 1, object: choices[i], handle: enc.encryptedValues[0], tx: r.transactionHash, gasUsed: r.gasUsed.toString() });
      save();
    }
    const p = await read(v.address, "proposal", [1n]);
    v.votingEnds = Number(p.votingEnds);
    v.tallyHandle = p.tally;
    save();
    // Nobody, not even the creator, may reveal a ballot or a running tally.
    await mustRefuse(`${name}: running tally before close`, p.tally);
    await mustRefuse(`${name}: a single ballot`, v.ballots[0].handle);
  }
  for (const h of holders) h.sdk.terminate();
  console.log("voting ends at", Math.max(...Object.values<any>(state.vaults).map((v) => v.votingEnds)));
}

if (phase === "resolve") {
  const holders = state.keys.map((k: Hex) => clients(k));
  const ends = Math.max(...Object.values<any>(state.vaults).map((v) => v.votingEnds));
  while (Number((await pc.getBlock()).timestamp) <= ends) await new Promise((r) => setTimeout(r, 20_000));
  for (const [name, v] of Object.entries<any>(state.vaults)) {
    await call(`close (${name})`, me, v.address, vaultAbi, "close", [1n]);
    const p = await read(v.address, "proposal", [1n]);
    v.verdictHandle = p.blocked;
    v.ballotsCount = Number(p.ballots);
    v.totalWeight = p.totalWeight.toString();
    const { dec, value, ms } = await decrypt(p.blocked);
    v.blocked = value;
    v.decryptMs = ms;
    v.clearKeys = Object.keys(dec.clearValues).length;
    console.log(name, "verdict blocked =", value, "decrypt ms", ms);
    // A flipped verdict with the genuine proof must not verify (simulation only).
    try {
      await pc.simulateContract({ account: me.account, address: v.address, abi: vaultAbi, functionName: "finalize", args: [1n, !value, dec.decryptionProof] });
      v.flippedRejected = false;
      console.log("SECURITY FAIL: flipped verdict accepted");
    } catch {
      v.flippedRejected = true;
    }
    await mustRefuse(`${name}: tally after close`, p.tally);
    const before = await pc.getBalance({ address: v.address });
    await call(`finalize (${name})`, me, v.address, vaultAbi, "finalize", [1n, value, dec.decryptionProof]);
    v.paidOut = (before - (await pc.getBalance({ address: v.address }))).toString();
    v.finalState = Number(await read(v.address, "state", [1n]));
    save();
    for (const [i, h] of holders.entries()) {
      await call(`holder ${i + 1} unlock (${name})`, h, v.address, vaultAbi, "unlock", [1n]);
      await call(`holder ${i + 1} claimReward (${name})`, h, v.address, vaultAbi, "claimReward", [1n]);
    }
    const ok = value === (name === "blocked") && (value ? v.paidOut === "0" : v.paidOut === v.amount);
    console.log(ok ? `LIVE PASS ${name}` : `LIVE FAIL ${name}`, "state", v.finalState, "paid out", formatEther(BigInt(v.paidOut)));
    v.pass = ok;
    save();
  }
  // Return the holders' leftover gas money.
  for (const [i, h] of holders.entries()) {
    const bal = await pc.getBalance({ address: h.account.address });
    const gasPrice = await pc.getGasPrice();
    const value = bal - 21_000n * gasPrice;
    if (value > 0n) {
      const hash = await h.walletClient.sendTransaction({ to: me.account.address, value, gas: 21_000n, gasPrice });
      await pc.waitForTransactionReceipt({ hash });
      await note(`holder ${i + 1} returns leftover`, hash);
    }
    h.sdk.terminate();
  }
  console.log("balance", formatEther(await pc.getBalance({ address: me.account.address })));
}

me.sdk.terminate();
process.exit(0);
