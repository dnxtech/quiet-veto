<!-- readme-schema: R1-web-app v1 -->
# Quiet Veto

A launch tax vault whose team withdrawals holders can block with sealed ballots. Nobody, the team included, can
read an individual choice. Built on BNB Smart Chain with Zama FHE and Flap Pool Launch.

## Demo

**Status:** not yet launched through Flap. The live testnet demo uses a **stand-in token**, and the Flap launch is
shown only on a **local fork** (a simulation). See [Contract addresses](#contract-addresses).

- App: https://dnxtech.github.io/quiet-veto/
- Video: https://youtu.be/utZpdykR8GM

## What it does

A small token's treasury is usually one team wallet, and saying "don't spend that" in public gets holders mocked or
banned.

1. The token launches on Flap with all of its trading tax going into a Quiet Veto vault.
2. The team asks to take BNB out. That opens a voting window.
3. Holders lock tokens and cast a ballot: **Object** or **No objection**. Both send the same kind of transaction and
   earn the same share of a reward pool, so casting one says nothing about the choice.
4. After the window, only one bit is revealed: **BLOCKED** or **ALLOWED**. Money moves only with a valid decryption
   proof for ALLOWED.

The vault has no owner, no upgrade path and no way to sweep funds.

## Quickstart

Needs [Foundry](https://getfoundry.sh) 1.11.0 and Node 26.

```bash
cd contracts && forge soldeer install && forge test
```

This runs the unit tests against Zama's local mocks. `./test.sh`, from the repository root, runs every check:
contracts, web app and scripts. To also run the launch test through the live Flap Portal on a
fork, set the RPC first:

```bash
cd contracts && BSC_TESTNET_RPC_URL=https://bsc-testnet-dataseed.bnbchain.org forge test
```

## Built at BNB Privacy Hackathon

- Tracks: **Flap** (Privacy-Powered Token Launches), **Zama** (confidential smart contracts), **Four.meme**
  (Private Moves, Public Memes).
- All code was written during the event. Prior work: none.
- Not ours: the interfaces and base contracts in `contracts/src/flap/`, copied unchanged from
  [FlapPoolLaunchVaultExample](https://github.com/flap-sh/FlapPoolLaunchVaultExample).

## How it works

| Piece | Role |
|---|---|
| `contracts/src/QuietVetoVault.sol` | Holds the BNB and locked ballots; adds encrypted objections; reveals one boolean |
| `contracts/src/QuietVetoFactory.sol` | Flap "pl-v1" factory; refuses a launch unless all tax goes to the vault |
| `scripts/` | Live smoke test and scripted BLOCKED and ALLOWED runs |
| `contracts/src/demo/StandIn.sol` | Demo only: a plain token and vault, used until the Flap launch happens |
| `web/` | One page: balances, ballot, verdict, unlock and claim |
| `scripts/video/` | Films real testnet runs and cuts them into the demo video |

The full picture: [docs/architecture.md](docs/architecture.md).

A withdrawal is blocked when the tokens behind objections reach a threshold (a launch setting; 5% is the suggested value, and the demo launch script uses 1% so the demo buy stays small).
Approvals are not counted, so the team cannot outvote holders with its own tokens. The tally is encrypted the whole
time; `close` compares it with the threshold under encryption and publishes only the result.

What stays private and what does not is in [docs/privacy-model.md](docs/privacy-model.md).
The path to Four.Meme is in [docs/four-meme-integration.md](docs/four-meme-integration.md).

## Tech stack

Solidity 0.8.27 · `@fhevm/solidity` 0.14.9 (the first version here with BSC configuration; npm's `latest` tag lacks it) ·
`@fhevm/forge` 0.14.1 · OpenZeppelin 5.1.0 · Foundry 1.11.0 · React, Vite, viem · `@zama-fhe/sdk` 3.10.0

## Run locally

Web app, against a deployed vault:

```bash
cd web && npm install && cp .env.example .env.local
```

Set `VITE_VAULT` and `VITE_TOKEN` in `web/.env.local` (`web/.env.production` holds the stand-in demo's), then:

```bash
cd web && npm run dev
```

Live smoke test (spends a little testnet BNB; put a testnet-only `DEPLOYER_PK` in `.env`):

```bash
cd contracts && forge build && cd ../scripts && npm install && npm run smoke
```

## Contract addresses

**Not yet launched through Flap.** The launch needs about 1.3 testnet BNB of seed liquidity that has not been
collected yet; the script (`contracts/script/Launch.s.sol`) has been rehearsed on a fork.

The live demo on BSC testnet uses the same vault code with a **stand-in ERC20 token**
([transactions](docs/evidence/standin/README.md)). The launch is shown on a
[local fork](docs/evidence/fork-launch/README.md), which is a simulation.

| What | Address (chain 97, source not verified) |
|---|---|
| Factory | [`0xE49C55f75FA239f7B3f5Be88d532a1c078dd8c79`](https://testnet.bscscan.com/address/0xE49C55f75FA239f7B3f5Be88d532a1c078dd8c79) |
| Stand-in deployer | [`0x819c01401ba16e060d6ab941e16d0228776241af`](https://testnet.bscscan.com/address/0x819c01401ba16e060d6ab941e16d0228776241af) |
| Stand-in token (**not a Flap launch**) | [`0x66E9b820070a320c8C044cAAB53229040bc55B76`](https://testnet.bscscan.com/address/0x66E9b820070a320c8C044cAAB53229040bc55B76) |
| Vault | [`0xE40DedEC2956ef2dD77271f83eb7Be30a5F79dBf`](https://testnet.bscscan.com/address/0xE40DedEC2956ef2dD77271f83eb7Be30a5F79dBf) |

An earlier check with other stand-in vaults is in [docs/evidence/live](docs/evidence/live/README.md).

## Roadmap

**Unaudited, testnet only.** Known limitations, in full in [docs/privacy-model.md](docs/privacy-model.md):

1. The verdict can reveal a large holder's choice.
2. A team that votes can learn about one bit per proposal.
3. Not receipt-free: voters can prove their own choice.
4. A holder above the threshold can block everything.
5. A threshold that counts pool tokens can be unreachable if set high.
6. Only BNB already in the vault is protected from Flap's protocol admins.
7. Unverified on Flap.sh.
8. Preparing a ballot is public, even if it is never sent.

Next: Flap launch on testnet, an OpenFour adapter, an audit, then receipt-free voting.

## License

[MIT](LICENSE). Flap's files keep their own SPDX headers.
