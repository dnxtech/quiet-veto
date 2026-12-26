// Read-only: would the live Portal accept a launch from our deployed factory? Sends nothing.
import { readFileSync } from "node:fs";
import { createPublicClient, formatEther, http, parseEther, type Hex } from "viem";
import { bscTestnet } from "viem/chains";
const data = readFileSync("launch.calldata", "utf8").trim() as Hex;
const account = "0xcCea8CF07421d5fce2e5Ff0ba3245f138Aa18f13";
const to = "0x000042108465206185A077Edc3F3fd2b49060000";
const stateOverride = [{ address: account as Hex, balance: parseEther("10") }];
for (const rpc of ["https://bsc-testnet-rpc.publicnode.com", "https://bsc-testnet-dataseed.bnbchain.org"]) {
  const pc = createPublicClient({ chain: bscTestnet, transport: http(rpc) });
  try {
    for (const value of ["1.25", "1.0"]) {
      try {
        const r = await pc.call({ account, to, data, value: parseEther(value), stateOverride });
        console.log(rpc, "value", value, "accepted, returns token", "0x" + r.data!.slice(26, 66));
        if (value === "1.25") {
          const gas = await pc.estimateGas({ account, to, data, value: parseEther(value), stateOverride });
          console.log("launch gas", gas.toString(), "fee at 0.1 gwei", formatEther(gas * 100_000_000n));
        }
      } catch (e: any) {
        console.log(rpc, "value", value, "rejected:", e.shortMessage, (e.details ?? "").slice(0, 120));
      }
    }
    break;
  } catch (e: any) {
    console.log(rpc, e.shortMessage);
  }
}
process.exit(0);
