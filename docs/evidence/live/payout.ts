import { readFileSync } from "node:fs";
import { createPublicClient, formatEther, http, parseAbi } from "viem";
import { bscTestnet } from "viem/chains";
const state = JSON.parse(readFileSync("state.json", "utf8"));
const abi = parseAbi(["function treasury() view returns (uint256)", "function state(uint256) view returns (uint8)"]);
for (const rpc of ["https://bsc-testnet-rpc.publicnode.com", "https://bsc-testnet-dataseed.bnbchain.org"]) {
  const pc = createPublicClient({ chain: bscTestnet, transport: http(rpc) });
  console.log(rpc);
  for (const name of ["blocked", "allowed"]) {
    const v = state.vaults[name];
    const r = await pc.getTransactionReceipt({ hash: state.txs.find((t: any) => t.label === `finalize (${name})`).hash });
    const now = await pc.getBalance({ address: v.address });
    const treasury = await pc.readContract({ address: v.address, abi, functionName: "treasury" });
    console.log(name, "status", r.status, "vault balance now", formatEther(now), "treasury", formatEther(treasury));
    try {
      const before = await pc.getBalance({ address: v.address, blockNumber: r.blockNumber - 1n });
      const after = await pc.getBalance({ address: v.address, blockNumber: r.blockNumber });
      console.log(name, "block", r.blockNumber, "before", formatEther(before), "after", formatEther(after), "moved", formatEther(before - after));
    } catch (e: any) {
      console.log(name, "historical read unavailable:", e.shortMessage);
    }
  }
}
process.exit(0);
