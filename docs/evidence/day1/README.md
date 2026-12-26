# Day-1 check: unaudited vault factory on BSC testnet

`output.txt` is the run. The two `.t.sol` files are throwaway probes, not product code.

To rerun: clone https://github.com/flap-sh/FlapPoolLaunchVaultExample at `29334f6`, init submodules, copy the two files
into `test/`, set `solc_version = "0.8.27"`, add `@fhevm/solidity` 0.14.9 and `encrypted-types` with matching
remappings, then run `forge test -vv` with `BSC_TESTNET_RPC_URL` and `BSC_RPC_URL` set.

Note on the pause control: forcing `setCreationPaused(true)` on the testnet fork did not stop the launch, from any of
three callers. The same launch on mainnet, where creation is paused, reverts with `CreationPaused()`. Why testnet
ignores the flag was not investigated.
