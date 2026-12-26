import { readFileSync } from "node:fs";
import type { Hex } from "viem";
import { clients, env, retry, send } from "./lib";

const artifact = JSON.parse(
  readFileSync(new URL("../contracts/out/FheProbe.sol/FheProbe.json", import.meta.url), "utf8"),
);
const c = clients(env("DEPLOYER_PK") as Hex);

const deployHash = await c.walletClient.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode.object });
const { contractAddress } = await c.publicClient.waitForTransactionReceipt({ hash: deployHash, confirmations: 2 });
if (!contractAddress) throw new Error("probe did not deploy");
console.log("probe", contractAddress);

const enc = await c.sdk.encrypt({
  values: [{ type: "ebool", value: true }],
  contractAddress,
  userAddress: c.account.address,
});
await send(c, contractAddress, artifact.abi, "submit", [enc.encryptedValues[0], enc.inputProof]);

const handle = (await c.publicClient.readContract({
  address: contractAddress,
  abi: artifact.abi,
  functionName: "result",
})) as Hex;
const dec = await retry(() => c.sdk.decryption.decryptPublicValues([handle]));
await send(c, contractAddress, artifact.abi, "finalize", [Boolean(dec.clearValues[handle]), dec.decryptionProof]);

const cleared = await c.publicClient.readContract({
  address: contractAddress,
  abi: artifact.abi,
  functionName: "cleared",
});
if (cleared !== true) throw new Error("SMOKE FAIL: cleared is not true");
console.log("SMOKE PASS");
c.sdk.terminate();
process.exit(0); // the SDK leaves handles open, so Node would not exit on its own
