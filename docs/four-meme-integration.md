# Quiet Veto on Four.Meme (OpenFour): integration path

**There is no OpenFour code in this repository.** Nothing below has been built or tested on OpenFour. It is read from
[openfour-docs](https://github.com/four-meme-community/openfour-docs) at commit `079a45e` (2026-11-17).

## The route
OpenFour lets a creator send a token's founder tax share to their own, unreviewed vault template, wrapped by the
platform's `ForwardVault` ("Unverified Royalty", developer guide section 25). `ForwardVault` clones the template with
EIP-1167, initialises the clone, and forwards native BNB tax to it.

That fits how `QuietVetoVault` already works: it is clone-safe, takes native BNB in an empty `receive()`, and does its
accounting lazily in `sync()`.

## What an adapter would need
A small template that exposes what `ForwardVault` calls:

| Needed by `ForwardVault` | Quiet Veto today |
|---|---|
| `initialize(token, quote, owner, roles, initData)` | `initialize(token, creator, params)`: add the five-argument form, require `quote` to be wrapped BNB, use `owner` as creator, ignore `roles` |
| `taxVaultToken()`, `taxVaultQuote()` returning the values given | add both getters |
| `authorWallet()` | return `address(0)`, which waives the 6% template royalty |
| `onERC20TaxReceived(asset, amount)` | add as a no-op (native quote only) |
| Payable `receive()` | already there |
| `moduleEncodeSchema()` describing `initData` | add, matching `Params` |

The documented base class is `BaseTaxVault`. Holder-share callbacks are not forwarded to templates, and Quiet Veto
does not need them.

Locking tokens should work unchanged: the docs say ordinary wallet-to-wallet transfers are not taxed, and the vault
already counts only what it receives.

## What would be weaker than on Flap
- **The vault cannot require the whole tax.** On Flap the factory rejects a launch unless all tax goes to the vault.
  OpenFour splits tax between founder, holders, burn and liquidity, chosen by the creator. The adapter would have to
  read the token's rates and refuse, or the app would have to show them.
- **The wrapper is the platform's.** `ForwardVault` is deployed behind an upgradeable beacon, so only BNB already
  forwarded into the Quiet Veto clone is protected.
- **Sender blacklist.** `TaxToken` can consult a shareholder manager that blacklists senders. If the vault were listed,
  voters could not unlock. This needs confirming with the OpenFour team.
- **Unreviewed.** The product UI marks this path "Unaudited"; using it does not mean OpenFour endorses the template.

## Next steps
1. Write the adapter and test it on OpenFour's BSC testnet fork workflow (`developer/fork-deploy`).
2. Ask OpenFour about the blacklist and about reading the founder rate at initialisation.
3. Only then list it as a template.
