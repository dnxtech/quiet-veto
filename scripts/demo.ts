import { readFileSync } from "node:fs";
import { erc20Abi, parseAbi, parseEther, type Abi, type Address, type Hex } from "viem";
import { clients, env, retry, send, type Clients } from "./lib";

const vaultAbi = JSON.parse(
  readFileSync(new URL("../contracts/out/QuietVetoVault.sol/QuietVetoVault.json", import.meta.url), "utf8"),
).abi as Abi;
const routerAbi = parseAbi([
  "function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256,address[],address,uint256) payable",
  "function swapExactTokensForETHSupportingFeeOnTransferTokens(uint256,uint256,address[],address,uint256)",
]);
const taxAbi = parseAbi([
  "function taxProcessor() view returns (address)",
  "function dispatch()",
  "function marketQuoteBalance() view returns (uint256)",
]);
const ROUTER = "0xc9D63ddCB9549578057EAB6A83a543DdFEE2b8c3";
const WBNB = "0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd";

const scenario = process.env.SCENARIO === "allowed" ? "allowed" : "blocked";
const token = env("TOKEN") as Address;
const vault = env("VAULT") as Address;
const creator = clients(env("DEPLOYER_PK") as Hex);
const holders = [clients(env("HOLDER1_PK") as Hex), clients(env("HOLDER2_PK") as Hex)];

const pc = creator.publicClient;
const read = <T>(functionName: string, args: unknown[] = []) =>
  pc.readContract({ address: vault, abi: vaultAbi, functionName, args }) as Promise<T>;
const balanceOf = (who: Address) =>
  pc.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [who] });
const deadline = async () => (await pc.getBlock()).timestamp + 600n;

async function topUp(c: Clients, target: bigint) {
  const have = await pc.getBalance({ address: c.account.address });
  if (have >= target) return;
  const hash = await creator.walletClient.sendTransaction({ to: c.account.address, value: target - have });
  await pc.waitForTransactionReceipt({ hash, confirmations: 2 });
}

async function buy(c: Clients, value: bigint) {
  await send(c, ROUTER, routerAbi, "swapExactETHForTokensSupportingFeeOnTransferTokens",
    [0n, [WBNB, token], c.account.address, await deadline()], value);
}

/** A Flap tax token has a tax processor; the stand-in token does not. */
const processor = await pc
  .readContract({ address: token, abi: taxAbi, functionName: "taxProcessor" })
  .catch(() => undefined);

/** One small buy, then sell half and rebuy until enough tax has built up to reach the vault. */
async function makeTax(processor: Address) {
  await send(creator, token, erc20Abi, "approve", [ROUTER, 2n ** 256n - 1n]);
  await buy(creator, parseEther(process.env.BUY_BNB ?? "0.06"));
  for (let i = 0; i < 20; i++) {
    const ready = await pc.readContract({ address: processor, abi: taxAbi, functionName: "marketQuoteBalance" });
    if (ready > 0n) break;
    const before = await pc.getBalance({ address: creator.account.address });
    await send(creator, ROUTER, routerAbi, "swapExactTokensForETHSupportingFeeOnTransferTokens",
      [(await balanceOf(creator.account.address)) / 2n, 0n, [token, WBNB], creator.account.address, await deadline()]);
    const proceeds = (await pc.getBalance({ address: creator.account.address })) - before;
    if (proceeds > 0n) await buy(creator, proceeds);
  }
  await send(creator, processor, taxAbi, "dispatch");
}

// The stand-in token has no tax, so revenue is sent by hand, on every run so each has a ballot reward.
if (processor && (await read<bigint>("treasury")) === 0n) {
  await makeTax(processor);
  await send(creator, vault, vaultAbi, "sync");
} else if (!processor && (await read<bigint>("rewardPool")) === 0n) {
  const hash = await creator.walletClient.sendTransaction({ to: vault, value: parseEther("0.001") });
  await pc.waitForTransactionReceipt({ hash, confirmations: 2 });
  console.log(`revenue sent by hand: https://testnet.bscscan.com/tx/${hash}`);
  await send(creator, vault, vaultAbi, "sync");
}

// Holder 1 gets 1.5x the blocking threshold and holder 2 half of it, out of the team wallet's tokens.
// Plain transfers are untaxed, so one buy serves both the tax and the two voters.
const supply = await pc.readContract({ address: token, abi: erc20Abi, functionName: "totalSupply" });
const [thresholdBps] = await read<readonly [number, number, number]>("params");
const threshold = (supply * BigInt(thresholdBps)) / 10_000n;
const stakes = [(threshold * 3n) / 2n, threshold / 2n];
for (const [i, holder] of holders.entries()) {
  await topUp(holder, parseEther("0.0005"));
  const missing = stakes[i]! - (await balanceOf(holder.account.address));
  if (missing <= 0n) continue;
  if ((await balanceOf(creator.account.address)) < missing) {
    throw new Error("the team wallet holds too few tokens; buy more (raise BUY_BNB) and rerun");
  }
  await send(creator, token, erc20Abi, "transfer", [holder.account.address, missing]);
}

// A new withdrawal can only be queued one voting period after the previous verdict.
const readyAt = await read<bigint>("nextQueueAt");
while ((await pc.getBlock()).timestamp <= readyAt) await new Promise((r) => setTimeout(r, 15_000));

const amount = (await read<bigint>("treasury")) / 2n;
await send(creator, vault, vaultAbi, "queueWithdrawal", [creator.account.address, amount, "marketing"]);
const id = await read<bigint>("proposalCount");

for (const [i, holder] of holders.entries()) {
  const object = scenario === "blocked" && i === 0;
  const enc = await holder.sdk.encrypt({
    values: [{ type: "ebool", value: object }],
    contractAddress: vault,
    userAddress: holder.account.address,
  });
  await send(holder, token, erc20Abi, "approve", [vault, 2n ** 256n - 1n]);
  await send(holder, vault, vaultAbi, "castBallot", [id, stakes[i], enc.encryptedValues[0], enc.inputProof]);
}

const ends = (await read<{ votingEnds: bigint }>("proposal", [id])).votingEnds;
while ((await pc.getBlock()).timestamp < ends) await new Promise((r) => setTimeout(r, 15_000));
await send(creator, vault, vaultAbi, "close", [id]);
const handle = (await read<{ blocked: Hex }>("proposal", [id])).blocked;
const dec = await retry(() => creator.sdk.decryption.decryptPublicValues([handle]));
const blocked = Boolean(dec.clearValues[handle]);
const before = await read<bigint>("treasury");
await send(creator, vault, vaultAbi, "finalize", [id, blocked, dec.decryptionProof]);
const after = await read<bigint>("treasury");
if (before - after !== (blocked ? 0n : amount)) throw new Error(`DEMO FAIL: treasury went from ${before} to ${after}`);
const { reward } = await read<{ reward: bigint }>("proposal", [id]);
for (const holder of holders) {
  await send(holder, vault, vaultAbi, "unlock", [id]);
  if (reward > 0n) await send(holder, vault, vaultAbi, "claimReward", [id]);
}

if (blocked !== (scenario === "blocked")) throw new Error(`DEMO FAIL: verdict was blocked=${blocked}`);
console.log(`DEMO PASS ${scenario}`);
for (const c of [creator, ...holders]) c.sdk.terminate();
process.exit(0); // the SDK leaves handles open, so Node would not exit on its own
