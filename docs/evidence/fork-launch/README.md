# Launch run on a LOCAL FORK (simulation, not a live launch)

[run.log](run.log) is the output of `contracts/test/Launch.fork.t.sol`, run on 2026-12-25.

A fork is a private copy of BSC testnet on one machine. The run uses the real Flap Portal code and state as copied,
but **nothing in it was sent to any chain**: its token and vault addresses do not exist on BSC testnet, and there are
no transactions to look up.

It shows that the factory launches through the Flap Portal, that trading tax reaches the vault, and that the team can
queue a withdrawal. It does not show ballots or a verdict: a fork cannot decrypt. Those are shown live, with a
stand-in token, in [../standin/README.md](../standin/README.md).

Reproduce:

```bash
cd contracts && BSC_TESTNET_RPC_URL=https://bsc-testnet-rpc.publicnode.com forge test --match-contract LaunchFork -vv
```
