import { ZamaSDK } from "@zama-fhe/sdk";
import { bscTestnet as bscTestnetFhe } from "@zama-fhe/sdk/chains";
import { createConfig } from "@zama-fhe/sdk/viem";
import { web } from "@zama-fhe/sdk/web";
import { createPublicClient, createWalletClient, custom, http, type Address, type EIP1193Provider } from "viem";
import { bscTestnet } from "viem/chains";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

const RPC = "https://bsc-testnet-dataseed.bnbchain.org";
export const VAULT = import.meta.env.VITE_VAULT as Address;
export const TOKEN = import.meta.env.VITE_TOKEN as Address;
export const publicClient = createPublicClient({ chain: bscTestnet, transport: http(RPC) });

export async function connect() {
  const provider = window.ethereum;
  if (!provider) throw new Error("No wallet found. Install a browser wallet and reload.");
  const picker = createWalletClient({ chain: bscTestnet, transport: custom(provider) });
  const [account] = await picker.requestAddresses();
  if (!account) throw new Error("No account selected.");
  await picker.switchChain({ id: bscTestnet.id }).catch(async () => {
    await picker.addChain({ chain: bscTestnet });
    await picker.switchChain({ id: bscTestnet.id });
  });
  const walletClient = createWalletClient({ account, chain: bscTestnet, transport: custom(provider) });
  const chain = { ...bscTestnetFhe, network: RPC };
  const sdk = new ZamaSDK(
    createConfig({ chains: [chain], publicClient, walletClient, relayers: { [chain.id]: web() } }),
  );
  return { account, walletClient, sdk };
}

export type Session = Awaited<ReturnType<typeof connect>>;
