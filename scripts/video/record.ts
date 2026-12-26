/**
 * Films two fresh runs on testnet through the built web app, in a headless Chrome with a throwaway profile.
 * The page gets a stand-in wallet whose requests are signed here, so no key ever enters the browser.
 * Steps check the chain first, so after a failure it can simply be run again.
 *
 * APP_URL must point at a served build of web/. Then: npm run video:record && npm run video:render
 * Output goes to video/out/, or to MEDIA_DIR.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve as absolute } from "node:path";
import { fileURLToPath } from "node:url";
import { erc20Abi, formatEther, parseAbi, parseEther, type Address, type Hex } from "viem";
import { clients, env, send, type Clients } from "../lib";
import { FORK, LAUNCHED, STAND_IN, storyFor, type SegmentId } from "./story";

const APP = process.env.APP_URL ?? "http://localhost:5198/quiet-veto/";
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const MEDIA = absolute(process.env.MEDIA_DIR ?? fileURLToPath(new URL("out/", import.meta.url)));
const WORK = join(MEDIA, "work");
const root = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
mkdirSync(WORK, { recursive: true });

const production = readFileSync(root("web/.env.production"), "utf8");
const setting = (name: string) => production.match(new RegExp(`^${name}=(0x[0-9a-fA-F]{40})$`, "m"))![1] as Address;
const vault = setting("VITE_VAULT");
const token = setting("VITE_TOKEN");
const vaultAbi = parseAbi([
  "struct Proposal { address recipient; uint64 votingEnds; uint64 resolvedAt; uint64 threshold; uint64 totalWeight; uint32 ballots; bool closed; uint8 outcome; uint256 amount; uint256 reward; bytes32 tally; bytes32 blocked; string reason; }",
  "struct Ballot { uint256 amount; bool unlocked; bool rewardClaimed; }",
  "function treasury() view returns (uint256)",
  "function rewardPool() view returns (uint256)",
  "function proposalCount() view returns (uint256)",
  "function nextQueueAt() view returns (uint256)",
  "function state(uint256) view returns (uint8)",
  "function proposal(uint256) view returns (Proposal)",
  "function ballotOf(uint256,address) view returns (Ballot)",
  "function sync()",
]);
const [NONE, VOTING, CLOSE, PROOF, PASSED, BLOCKED] = [0, 1, 2, 3, 4, 5];

const team = clients(env("DEPLOYER_PK") as Hex);
const holders = [clients(env("HOLDER1_PK") as Hex), clients(env("HOLDER2_PK") as Hex)] as const;
const pc = team.publicClient;
const at = { address: vault, abi: vaultAbi } as const;
const count = () => pc.readContract({ ...at, functionName: "proposalCount" });
const stateOf = (id: bigint) => pc.readContract({ ...at, functionName: "state", args: [id] });
const proposalOf = (id: bigint) => pc.readContract({ ...at, functionName: "proposal", args: [id] });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (text: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${text}`);

/** Which proposals were filmed, and the ballot transactions, kept so a rerun does not start over. */
const statePath = join(WORK, "state.json");
const saved: { blockedId?: string; allowedId?: string; ballots: { who: string; hash: Hex }[]; shots: Partial<Record<SegmentId, string[]>> } =
  existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : { ballots: [], shots: {} };
const persist = () => writeFileSync(statePath, JSON.stringify({ ...saved, standIn }, null, 2));

/** The stand-in token has its own symbol; anything else is taken to be a real Flap launch. */
const standIn = (await clients(env("DEPLOYER_PK") as Hex).publicClient.readContract({
  address: token, abi: erc20Abi, functionName: "symbol",
})) === "STANDIN";
const BANNER = standIn ? STAND_IN : LAUNCHED;

// --- browser ---

const chrome = spawn(CHROME, [
  "--headless=new", "--remote-debugging-port=9333", `--user-data-dir=${mkdtempSync(join(tmpdir(), "qv-video-"))}`,
  "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "about:blank",
], { stdio: "ignore" });
process.on("exit", () => chrome.kill());

async function pageSocket(): Promise<WebSocket> {
  for (let i = 0; i < 50; i++) {
    try {
      const targets = (await (await fetch("http://127.0.0.1:9333/json/list")).json()) as { type: string; webSocketDebuggerUrl: string }[];
      const page = targets.find((t) => t.type === "page");
      if (page) {
        const socket = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
        return socket;
      }
    } catch { /* Chrome is still starting */ }
    await sleep(200);
  }
  throw new Error("Chrome did not start");
}

const socket = await pageSocket();
let serial = 0;
const waiting = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
function cdp(method: string, params: object = {}): Promise<any> {
  const id = ++serial;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }));
}
socket.onmessage = (event) => {
  const message = JSON.parse(String(event.data));
  if (message.id) {
    const call = waiting.get(message.id)!;
    waiting.delete(message.id);
    if (message.error) call.reject(new Error(message.error.message));
    else call.resolve(message.result);
  } else if (message.method === "Runtime.bindingCalled" && message.params.name === "walletBridge") {
    void answer(JSON.parse(message.params.payload));
  }
};

async function evaluate<T = unknown>(expression: string): Promise<T> {
  const { result, exceptionDetails } = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value as T;
}

// --- the stand-in wallet ---

let actor: Clients = team;

async function answer({ id, method, params }: { id: number; method: string; params?: any[] }) {
  try {
    const value = await walletRequest(method, params ?? []);
    await evaluate(`window.__walletReply(${id}, true, ${JSON.stringify(value)})`);
  } catch (error) {
    log(`wallet ${method} failed: ${(error as Error).message.slice(0, 200)}`);
    await evaluate(`window.__walletReply(${id}, false, ${JSON.stringify((error as Error).message.slice(0, 200))})`);
  }
}

async function walletRequest(method: string, params: any[]): Promise<unknown> {
  switch (method) {
    case "eth_requestAccounts":
    case "eth_accounts":
      return [actor.account.address];
    case "eth_chainId":
      return "0x61";
    case "wallet_switchEthereumChain":
    case "wallet_addEthereumChain":
      return null;
    case "eth_sendTransaction": {
      const { to, data, value } = params[0];
      for (let attempt = 1; ; attempt++) {
        try {
          return await actor.walletClient.sendTransaction({ to, data, value: value ? BigInt(value) : undefined });
        } catch (error) {
          // The wallet is shared with other work, so a nonce can be taken between reading and sending.
          if (attempt === 5 || !/nonce|underpriced|already known/i.test((error as Error).message)) throw error;
          await sleep(6000);
        }
      }
    }
    default:
      return actor.publicClient.request({ method, params } as any);
  }
}

const shim = `window.ethereum = (() => {
  const waiting = new Map(); let n = 0;
  window.__walletReply = (id, ok, value) => {
    const call = waiting.get(id); waiting.delete(id);
    ok ? call.resolve(value) : call.reject(new Error(value));
  };
  return {
    request: ({ method, params }) => new Promise((resolve, reject) => {
      const id = ++n; waiting.set(id, { resolve, reject });
      window.walletBridge(JSON.stringify({ id, method, params }));
    }),
    on() {}, removeListener() {},
  };
})();`;

await cdp("Page.enable");
await cdp("Runtime.enable");
await cdp("Runtime.addBinding", { name: "walletBridge" });
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: shim });
await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1.5, mobile: false });

// --- page helpers ---

async function until(expression: string, what: string, seconds = 120) {
  for (let i = 0; i < seconds * 2; i++) {
    if (await evaluate<boolean>(`Boolean(${expression})`)) return;
    await sleep(500);
  }
  throw new Error(`timed out waiting for ${what}`);
}
const text = (needle: string) => `document.body.innerText.includes(${JSON.stringify(needle)})`;
const button = (label: string) => `[...document.querySelectorAll("button")].find((b) => b.textContent === ${JSON.stringify(label)})`;

/** Clicks a button and waits for the result, trying again if the app reports an error. */
async function press(label: string, done: string, during?: () => Promise<void>) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    await until(`${button(label)} && !${button(label)}.disabled`, `the "${label}" button`);
    await evaluate(`${button(label)}.click()`);
    if (during && attempt === 1) {
      await sleep(600);
      await during();
    }
    await until(`(${done}) || document.querySelector(".error")`, `the result of "${label}"`, 180);
    if (await evaluate<boolean>(`Boolean(${done})`)) return;
    log(`app error after "${label}": ${await evaluate<string>(`document.querySelector(".error").textContent`)}`);
    await sleep(10_000);
  }
  throw new Error(`"${label}" kept failing`);
}

async function signIn(who: Clients) {
  actor = who;
  await cdp("Page.navigate", { url: APP });
  await sleep(500);
  await until(button("Connect wallet"), "the app");
  await evaluate(`${button("Connect wallet")}.click()`);
  const short = `${who.account.address.slice(0, 6)}…${who.account.address.slice(-4)}`;
  await until(`${button(short)} && ${text("Treasury (vetoable)")}`, "the connected page");
  await sleep(2500); // let the balances settle
}

/** Saves one frame of `segment`, with the honesty banner, a caption and an optional highlight. */
async function shot(segment: SegmentId, banner: string, options: { scrollTo?: string; highlight?: string } = {}) {
  const caption = storyFor(standIn).find((s) => s.id === segment)!.caption;
  await evaluate(`(() => {
    const bar = (id, css, body) => { const d = document.createElement("div"); d.id = id; d.textContent = body;
      d.style.cssText = "position:fixed;left:0;right:0;z-index:99;text-align:center;font-family:ui-sans-serif,system-ui;" + css; document.body.append(d); };
    document.querySelectorAll("#qv-top,#qv-bottom").forEach((d) => d.remove());
    document.body.style.padding = "40px 0 ${caption ? 64 : 0}px";
    bar("qv-top", "top:0;padding:10px;background:#e8b34a;color:#0d0f12;font-size:17px;font-weight:700", ${JSON.stringify(banner)});
    ${caption ? `bar("qv-bottom", "bottom:0;padding:18px;background:#000c;color:#fff;font-size:21px", ${JSON.stringify(caption)});` : ""}
    const target = ${options.scrollTo ?? "null"};
    if (target) window.scrollTo(0, target.getBoundingClientRect().top + window.scrollY - 60); else window.scrollTo(0, 0);
    const lit = ${options.highlight ?? "null"};
    if (lit) lit.style.outline = "4px solid #e8b34a";
  })()`);
  await sleep(250);
  const { data } = await cdp("Page.captureScreenshot", { format: "png" });
  const list = (saved.shots[segment] ??= []);
  const file = `${segment}-${list.length + 1}.png`;
  writeFileSync(join(WORK, file), Buffer.from(data, "base64"));
  list.push(file);
  persist();
  await evaluate(`(() => { document.querySelectorAll("#qv-top,#qv-bottom").forEach((d) => d.remove()); document.body.style.padding = "";
    const lit = ${options.highlight ?? "null"}; if (lit) lit.style.outline = ""; })()`);
}

/** A full-screen card drawn by us, not by the app. */
async function card(segment: SegmentId, banner: string, html: string) {
  await cdp("Page.navigate", { url: "about:blank" });
  await sleep(300);
  const style = `<style>body{margin:0;height:600px;display:flex;flex-direction:column;justify-content:center;align-items:center;
    background:#0d0f12;color:#e8e6e1;font-family:ui-sans-serif,system-ui;text-align:center}
    h1{font-size:64px;margin:0 0 18px}h2{font-size:30px;margin:0 0 24px}p{font-size:22px;color:#8d93a0;margin:8px}
    pre{text-align:left;font:17px/1.55 ui-monospace,Menlo,monospace;background:#15181d;border:1px solid #2a2e35;border-radius:12px;padding:22px 28px}
    table{border-collapse:collapse;font-size:21px;text-align:left}td,th{padding:12px 22px;border-bottom:1px solid #2a2e35}
    code{font-family:ui-monospace,Menlo,monospace}</style>`;
  await evaluate(`document.head.innerHTML = ${JSON.stringify(style)}; document.body.innerHTML = ${JSON.stringify(html)};`);
  await shot(segment, banner);
}

const redo = (segment: SegmentId) => { saved.shots[segment] = []; persist(); };

// --- chain helpers ---

/** Voters are kept able to pay gas. The stand-in has no tax, so each of its runs gets revenue by hand. */
async function prepare() {
  for (const holder of holders) {
    const have = await pc.getBalance({ address: holder.account.address });
    if (have < parseEther("0.0003")) {
      const hash = await team.walletClient.sendTransaction({ to: holder.account.address, value: parseEther("0.0004") - have });
      await pc.waitForTransactionReceipt({ hash, confirmations: 2 });
    }
  }
  if (standIn && (await pc.readContract({ ...at, functionName: "rewardPool" })) === 0n) {
    const hash = await team.walletClient.sendTransaction({ to: vault, value: parseEther("0.001") });
    await pc.waitForTransactionReceipt({ hash, confirmations: 2 });
    await send(team, vault, vaultAbi, "sync");
  }
}

/** Queues a withdrawal through the app, as the team. Returns its number. */
async function request(film: boolean): Promise<bigint> {
  const readyAt = await pc.readContract({ ...at, functionName: "nextQueueAt" });
  while ((await pc.getBlock()).timestamp <= readyAt) await sleep(15_000);
  await prepare();
  const next = (await count()) + 1n;
  await signIn(team);
  if (film) {
    redo("request");
    await shot("request", BANNER, {});
    await shot("request", BANNER, { scrollTo: `${button("Request half the treasury")}.closest("section")`, highlight: button("Request half the treasury") });
  }
  await press("Request half the treasury", text(`Withdrawal #${next}`));
  await until(text("left to object"), "the countdown");
  if (film) await shot("request", BANNER, {});
  log(`queued withdrawal #${next}`);
  return next;
}

async function vote(id: bigint, holder: Clients, tokens: string, choice: "Object" | "No objection", segment?: SegmentId) {
  const ballot = await pc.readContract({ ...at, functionName: "ballotOf", args: [id, holder.account.address] });
  if (ballot.amount > 0n) return;
  await signIn(holder);
  const input = `document.querySelector(".ballot input")`;
  await until(input, "the ballot form");
  await evaluate(`(() => { const el = ${input};
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(tokens)});
    el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  const section = `${input}.closest("section")`;
  if (segment) {
    redo(segment);
    await shot(segment, BANNER, { scrollTo: section, highlight: button(choice) });
  }
  const short = `${holder.account.address.slice(0, 6)}…${holder.account.address.slice(-4)}`;
  const listed = `[...document.querySelectorAll("tbody td")].some((td) => td.textContent === ${JSON.stringify(short)})`;
  const nonce = await pc.getTransactionCount({ address: holder.account.address });
  await press(choice, listed, segment ? () => shot(segment, BANNER, {}) : undefined);
  if (segment) await shot(segment, BANNER, { scrollTo: `document.querySelector("h3")` });
  log(`ballot cast on #${id} (nonce ${nonce})`);
}

/** The castBallot transaction each holder sent, found by scanning the recent blocks. */
async function findBallots(since: bigint) {
  const wanted = new Set(holders.map((h) => h.account.address.toLowerCase()));
  const found: { who: string; hash: Hex }[] = [];
  const latest = await pc.getBlockNumber();
  for (let n = since; n <= latest && wanted.size; n++) {
    const block = await pc.getBlock({ blockNumber: n, includeTransactions: true });
    for (const tx of block.transactions) {
      const from = tx.from.toLowerCase();
      if (wanted.has(from) && tx.to?.toLowerCase() === vault.toLowerCase()) {
        wanted.delete(from);
        found.push({ who: tx.from, hash: tx.hash });
      }
    }
  }
  return found;
}

async function ballotsCard() {
  const rows = await Promise.all(saved.ballots.map(async ({ who, hash }, i) => {
    const tx = await pc.getTransaction({ hash });
    const words = tx.input.slice(10).match(/.{64}/g)!;
    return `<tr><th>Holder ${i + 1}</th><td><code>${who.slice(0, 6)}…${who.slice(-4)}</code></td><td>castBallot</td>
      <td>${formatEther(BigInt(`0x${words[1]}`))} locked</td><td><code>0x${words[2]!.slice(0, 16)}…</code></td>
      <td><code>${hash.slice(0, 10)}…</code></td></tr>`;
  }));
  redo("ballots");
  await card("ballots", BANNER, `<h2>Two ballots, read back from BSC testnet</h2>
    <table><tr><th></th><th>Voter</th><th>Call</th><th>Tokens</th><th>Encrypted choice</th><th>Transaction</th></tr>${rows.join("")}</table>
    <p>Same function, same shape. The choice is a ciphertext handle that nobody is allowed to decrypt.</p>`);
}

async function waitForVotingToEnd(id: bigint) {
  const { votingEnds } = await proposalOf(id);
  log(`waiting for voting on #${id} to end`);
  while ((await pc.getBlock()).timestamp < votingEnds) await sleep(15_000);
}

async function resolve(id: bigint, expect: number, film?: { close: SegmentId; verdict: SegmentId }) {
  await signIn(holders[1]);
  if ((await stateOf(id)) === CLOSE) {
    if (film) {
      redo(film.close);
      await shot(film.close, BANNER, { highlight: button("Close voting"), scrollTo: `${button("Close voting")}.closest("section")` });
    }
    await press("Close voting", button("Publish the verdict"));
  }
  if ((await stateOf(id)) === PROOF) {
    if (film) await shot(film.close, BANNER, { highlight: button("Publish the verdict"), scrollTo: `${button("Publish the verdict")}.closest("section")` });
    await press("Publish the verdict", `document.querySelector(".verdict")`, film ? () => shot(film.close, BANNER, {}) : undefined);
  }
  const state = await stateOf(id);
  if (state !== expect) throw new Error(`withdrawal #${id} ended in state ${state}, expected ${expect}`);
  await until(`document.querySelector(".verdict")`, "the verdict");
  await sleep(7000); // one refresh, so the balances match the verdict
  if (film) {
    if (film.verdict === "blocked") redo("blocked");
    await shot(film.verdict, BANNER, {});
    await shot(film.verdict, BANNER, { scrollTo: `document.querySelector(".verdict").closest("section")`, highlight: `document.querySelector(".verdict")` });
  }
  log(`withdrawal #${id}: ${state === BLOCKED ? "BLOCKED" : "ALLOWED"}`);
}

async function collect(id: bigint) {
  for (const holder of holders) {
    const ballot = await pc.readContract({ ...at, functionName: "ballotOf", args: [id, holder.account.address] });
    if (ballot.amount === 0n || (ballot.unlocked && ballot.rewardClaimed)) continue;
    await signIn(holder);
    if (!ballot.unlocked) await press("Unlock my tokens", `!${button("Unlock my tokens")}`);
    if (!ballot.rewardClaimed && (await proposalOf(id)).reward > 0n) await press("Claim my reward", `!${button("Claim my reward")}`);
  }
}

// --- the film ---

redo("title");
await card("title", BANNER, `<h1>Quiet Veto</h1><h2>Holders can block a team withdrawal.<br>Each choice is sealed; only the verdict is revealed.</h2>
  <p>BNB Smart Chain · Zama FHE · Flap Pool Launch</p>`);

redo("launch");
if (standIn) {
  const forkLines = readFileSync(root("docs/evidence/fork-launch/run.log"), "utf8").split("\n")
    .filter((line) => /LOCAL FORK|A simulation|\[fork\]|a fork cannot/.test(line)).map((line) => line.trim().replace(/</g, "&lt;"));
  await card("launch", FORK, `<pre>$ forge test --match-contract LaunchFork -vv\n\n${forkLines.join("\n")}</pre>`);
} else {
  await card("launch", LAUNCHED, `<h2>Launched through Flap Pool Launch</h2>
    <p>Token <code>${token}</code></p><p>Vault <code>${vault}</code></p><p>BSC testnet, chain 97</p>`);
}

// DRY=1 checks the browser, the wallet bridge and the app without sending anything.
if (process.env.DRY) {
  await signIn(holders[0]);
  await shot("limits", BANNER, {});
  log("dry run fine");
  process.exit(0);
}

// Run 1: blocked
if (!saved.blockedId) {
  const next = (await count()) + 1n;
  const current = await count();
  saved.blockedId = String(current > 0n && (await stateOf(current)) === VOTING ? current : next);
  persist();
}
const first = BigInt(saved.blockedId);
if ((await count()) < first) await request(true);
if ((await stateOf(first)) === VOTING) {
  const since = await pc.getBlockNumber();
  await vote(first, holders[0], "15000", "Object", "object");
  await vote(first, holders[1], "5000", "No objection", "approve");
  if (saved.ballots.length < 2) {
    saved.ballots = await findBallots(since);
    persist();
  }
}
if (saved.ballots.length === 2) await ballotsCard();
if ([VOTING, CLOSE, PROOF].includes(await stateOf(first))) {
  await waitForVotingToEnd(first);
  await resolve(first, BLOCKED, { close: "close", verdict: "blocked" });
}
await collect(first);

// Run 2: allowed
if (!saved.allowedId) {
  saved.allowedId = String(first + 1n);
  persist();
}
const second = BigInt(saved.allowedId);
if ((await count()) < second) await request(false);
if ((await stateOf(second)) === VOTING) {
  redo("allowed");
  await vote(second, holders[0], "15000", "No objection");
  await vote(second, holders[1], "5000", "No objection");
}
if ([VOTING, CLOSE, PROOF].includes(await stateOf(second))) {
  await waitForVotingToEnd(second);
  await resolve(second, PASSED, { close: "allowed", verdict: "allowed" });
}
await collect(second);

await card("secrets", BANNER, `<h2>What is encrypted, and who can decrypt it</h2><table>
  <tr><th>Your choice</th><td>encrypted in your browser</td><td>nobody</td></tr>
  <tr><th>Running tally</th><td>added up while encrypted</td><td>nobody</td></tr>
  <tr><th>Verdict</th><td>blocked or allowed</td><td>anyone, after voting closes</td></tr>
  <tr><th>Voters and amounts</th><td>not encrypted</td><td>public</td></tr></table>
  <p>The vault has no owner, no upgrade path and no way to sweep funds.</p>`);

await signIn(holders[1]);
redo("limits");
await shot("limits", BANNER, { scrollTo: `document.querySelector(".limits")` });

redo("end");
await card("end", BANNER, `<h1>Quiet Veto</h1><h2>Sealed vetoes for launch treasuries</h2>
  <p>Vault on BSC testnet <code>${vault}</code></p><p>${standIn ? "Stand-in token" : "Token"} <code>${token}</code></p>
  ${standIn ? "<p>The Flap launch is so far only simulated on a local fork</p>" : ""}<p>Unaudited · testnet only</p>`);

const balance = await pc.getBalance({ address: team.account.address });
const held = await Promise.all(holders.map((h) => pc.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [h.account.address] })));
log(`FILMED. team wallet ${formatEther(balance)} tBNB; voters hold ${held.map((v) => formatEther(v)).join(" and ")} tokens`);
for (const c of [team, ...holders]) c.sdk.terminate();
process.exit(0);
