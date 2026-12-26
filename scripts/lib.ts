import { createPublicClient, createWalletClient, http, type Abi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { ZamaSDK } from "@zama-fhe/sdk";
import { bscTestnet as bscTestnetFhe } from "@zama-fhe/sdk/chains";
import { node } from "@zama-fhe/sdk/node";
import { createConfig } from "@zama-fhe/sdk/viem";

export const RPC = process.env.BSC_TESTNET_RPC_URL ?? "https://bsc-testnet-dataseed.bnbchain.org";

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set in .env`);
  return value;
}

export function clients(key: Hex) {
  const account = privateKeyToAccount(key);
  const publicClient = createPublicClient({ chain: bscTestnet, transport: http(RPC) });
  const walletClient = createWalletClient({ account, chain: bscTestnet, transport: http(RPC) });
  const chain = { ...bscTestnetFhe, network: RPC };
  const sdk = new ZamaSDK(
    createConfig({ chains: [chain], publicClient, walletClient, relayers: { [chain.id]: node() } }),
  );
  return { account, publicClient, walletClient, sdk };
}

export type Clients = ReturnType<typeof clients>;

export async function send(
  c: Clients,
  address: Address,
  abi: Abi,
  functionName: string,
  args: readonly unknown[] = [],
  value?: bigint,
): Promise<Hex> {
  const { request } = await c.publicClient.simulateContract({
    account: c.account,
    address,
    abi,
    functionName,
    args,
    value,
  });
  const hash = await c.walletClient.writeContract(request);
  // Two confirmations: the public RPC is load-balanced and a read right after one can return old state.
  const receipt = await c.publicClient.waitForTransactionReceipt({ hash, confirmations: 2 });
  if (receipt.status !== "success") throw new Error(`${functionName} reverted: ${hash}`);
  console.log(`${functionName}: https://testnet.bscscan.com/tx/${hash}`);
  return hash;
}

export async function retry<T>(fn: () => Promise<T>, attempts = 15, delayMs = 8000): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (error) {
      if (i >= attempts) throw error;
      console.log(`attempt ${i} failed, retrying: ${(error as Error).message.slice(0, 160)}`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
