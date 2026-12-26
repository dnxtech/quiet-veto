# Quiet Veto: privacy model

## Assets
- **The treasury BNB** held in the vault. It should leave only after a ballot window in which holders did not block it.
- **A holder's choice**, object or not. It should not be readable by the team, by other holders or by chain observers.

## Adversaries
| Who | What they want | What stops them |
|---|---|---|
| Team (token creator) | Take the treasury; learn who objected | No owner, upgrade or sweep function; choices are encrypted; the running count is not decryptable |
| Briber or bully | Proof of how someone voted | Little: see Limitations 3 |
| Chain observer | Reconstruct choices | Both choices are the same function, same fields, same reward |
| Zama operators | Read ballots | Threshold decryption: no single operator holds the key (see Trust assumptions) |

## What is hidden and what is public
| Data | Who can read it |
|---|---|
| A voter's choice | Nobody. The ballot handle is not stored and no account is granted access. |
| Objection count | Nobody. Only the vault contract is allowed on the handle and no function grants anyone else. |
| The verdict | Everyone, after `close`. Its cleartext is also posted on Zama's Gateway chain (10901). |
| Who voted, with how much, when | Everyone: the tokens are locked on-chain. |
| That a wallet prepared a ballot for this vault | Everyone (Gateway chain), even if the ballot is never sent. |
| Who asked for the verdict to be decrypted | Not recorded with the Gateway events we inspected. The relayer's own logs were not checked. |

Checked on BSC testnet on 2026-12-25: the relayer refused the running count and single ballots
(`not_allowed_on_host_acl`), and no Gateway decryption record existed for them. See
[evidence/live/README.md](evidence/live/README.md).

## Trust assumptions
- Zama's KMS threshold network holds the decryption key and does not collude.
- Zama's coprocessor computes the encrypted operations honestly, and its relayer is available. If it is not,
  nothing moves: a proposal expires after 7 days and the BNB stays in the vault.
- BNB Smart Chain orders and keeps transactions honestly.
- Flap's Portal and tax processor behave as published. Flap's admins control them.

## Limitations
1. **The verdict can reveal a choice.** Weights are public. If only a large holder could have pushed the objections
   over the threshold, BLOCKED names that holder, and ALLOWED says they did not object. Our own two-voter testnet run
   did exactly this.
2. **The team can probe.** A team that votes with its own sealed weight can learn about one bit per proposal. The
   cooldown limits the rate.
3. **Not receipt-free.** A voter can prove their own choice to someone else. Taking part is public.
4. **A large holder can freeze the treasury.** Anyone above the threshold can block every proposal.
5. **The threshold is a share of total supply,** including tokens in the pool. Set too high, it is unreachable.
6. **Only BNB already in the vault is protected.** Flap's protocol admins control the Portal and tax processor.
7. **Unaudited, testnet only.** Once launched, Flap.sh would show the vault as UNVERIFIED. The current testnet demo
   uses a stand-in token and is not a Flap launch.
8. **Preparing a ballot is public.** Encrypting it posts the voter's address, the vault and the ballot handle on
   Zama's Gateway chain, before any BSC transaction.

## Misuse risks
- A large holder uses the veto to extract concessions from the team by blocking everything.
- A team launches with the shortest allowed window (10 minutes) or a high threshold, so the veto exists on paper only.
  Both values are public in the vault; the app warns when the window is under 48 hours.
- A team splits its own supply across wallets and votes many times to learn about other voters.
- A project advertises "private voting" and drops the limits above. The app lists them on the page.

## What would fix them
- **Receipt-freeness** needs voters to be able to switch keys or re-vote without anyone knowing, in the style of MACI.
- **Large-holder exposure** shrinks with a minimum number of ballots before a verdict is published, or with a
  per-address weight cap (which needs an identity check to mean anything).
- **Public preparation** would need inputs submitted through a relayer that does not publish the sender.
- **Trust in the contracts** needs an audit, then Flap verification.
