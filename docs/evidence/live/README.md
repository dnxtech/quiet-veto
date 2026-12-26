# Live check on BSC testnet, 2026-12-25

Throwaway check of the prototype, not product code. Real Zama testnet, real relayer, chain 97.
**Not covered:** a real Flap launch, tax arriving from a Flap token, the browser app, `Launch.s.sol`, `demo.ts`.
The two vaults used a stand-in ERC20 and were funded by plain transfer.

## Result

| Check | Outcome |
|---|---|
| Encrypt, submit, public decrypt, verify on-chain (`FheProbe`) | pass (`smoke.log`) |
| Vault A: 6% of supply objects, 1% approves | BLOCKED; no payout; treasury unchanged |
| Vault B: 6% approves, 1% objects (threshold 5%) | Passed; 0.00045 tBNB paid to the creator |
| Verdict flipped, genuine proof (simulated `finalize`) | rejected, both vaults |
| Relayer asked for a tally or a single ballot | refused (`raw.log`, `resolve.log`) |
| Ballot reward claim and token unlock, 2 voters x 2 vaults | succeeded |
| Live-node simulation of the Flap launch with the deployed factory | accepted at 1.25 tBNB, rejected at 1.0 |

`resolve.log` says `LIVE FAIL allowed`. That is a bug in the check script, not in the vault: it read the vault
balance from a lagging RPC node straight after `finalize`. The block itself shows 0.00045 tBNB leaving
(`payout.log`).

Timing: encrypt 11.5 s (first call), public decrypt 7.0 to 11.2 s.

## What each step reveals publicly

| Step | Public | Private | How checked |
|---|---|---|---|
| Encrypt a ballot (before any BSC transaction) | Zama Gateway chain 10901: voter address, vault, ballot handle | the choice | `gateway-inputs.log` |
| `approve`, `castBallot` (BSC) | voter, amount locked, proposal, ciphertext handle and input proof | the choice | contract and events |
| Voting, and after `close` | voter count, total weight, the fact of each ballot | tally, each ballot | `raw.log`: `not_allowed_on_host_acl`, with a public handle as control |
| `close` (BSC) | handle of the verdict, now publicly decryptable | tally | contract |
| Public decrypt | Gateway chain: verdict handle, **cleartext verdict**, KMS signatures; sent by a relayer address | who asked (no address of ours in those events; the relayer's own logs were not checked) | `gateway-verdicts.log` |
| `finalize` (BSC) | verdict, proof, who paid the gas | tally | transaction |
| `unlock`, `claimReward` (BSC) | amount and reward per voter (reward follows amount, not choice) | the choice | contract |

No Gateway decryption record exists for either tally or any of the four ballots over the whole run
(`gateway-private-handles.log`).

Two things to take from this:

1. **Preparing a ballot is already public.** The Gateway record appears at encryption, even if the ballot is never sent.
2. **This run's verdicts name the larger voter.** Weights are public (60,000 and 10,000 tokens, threshold 50,000),
   so BLOCKED means the larger one objected and Passed means they did not. This is stated limitation 1 of the spec.

Gas did not follow the choice: in the same ballot position, object and approve cost 459,417 / 454,617 and
425,229 / 420,441, with each pair swapping sides while the gap stayed about 4,800. Four samples only.

## Cost

0.00255 tBNB in 40 transactions: 0.00120 gas, 0.00135 left in the two check vaults (they have no sweep).
Wallet afterwards: 0.097068 tBNB, next nonce 31.

The Flap launch did not fit the 0.06 tBNB budget: the pool needs a 1.25 tBNB seed. Launch gas is 4.75M
(0.00047 tBNB). Launch plus the scripted demo needs about 1.7 tBNB.

## Deployed on chain 97 (bytecode only, source not verified)

| What | Address |
|---|---|
| FheProbe | `0x532706936f29f90d912afdfac9c2ab446be5d50f` |
| QuietVetoFactory (prototype) | `0x0050b8ccf7ace5007203d827c04039e33ef31f39` |
| Vault A, blocked | `0x10cEe0bB9b2b539621ba66f8d9d291C920521AF0` |
| Vault B, passed | `0x3D5dc3E21dBFc61515fd88cdFE296fc5BA927F2F` |
| Stand-in token | `0x325267356e1c48813e1cf373ae64257e32ae012f` |
| Clone harness | `0xe60ac5453d4db28f11a0c39f81e35c9f5c1d4a58` |

Every transaction hash is in `results.json`. Scripts here are a record; they ran from a temporary folder next to
the prototype contracts from the build plan.
