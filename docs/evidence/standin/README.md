# Live testnet demo with a stand-in token (not a Flap launch)

Run on BSC testnet (chain 97) on 2026-12-25/26 with `contracts/script/StandIn.s.sol` and `scripts/demo.ts`.

The token is a plain ERC20 standing in for a Flap launch token. It was **not launched through Flap**, it has no
trading tax, and the vault's treasury was funded by hand. The vault code and the Zama encryption and decryption are
real. The Flap launch is shown separately, on a [local fork](../fork-launch/README.md) (a simulation).

The blocking threshold is 1% of supply and the voting window 10 minutes (demo settings).

| What | Address (chain 97, source not verified) |
|---|---|
| Factory | [`0xE49C55f75FA239f7B3f5Be88d532a1c078dd8c79`](https://testnet.bscscan.com/address/0xE49C55f75FA239f7B3f5Be88d532a1c078dd8c79) |
| Stand-in deployer | [`0x819c01401ba16e060d6ab941e16d0228776241af`](https://testnet.bscscan.com/address/0x819c01401ba16e060d6ab941e16d0228776241af) |
| Stand-in token (**not a Flap launch**) | [`0x66E9b820070a320c8C044cAAB53229040bc55B76`](https://testnet.bscscan.com/address/0x66E9b820070a320c8C044cAAB53229040bc55B76) |
| Vault | [`0xE40DedEC2956ef2dD77271f83eb7Be30a5F79dBf`](https://testnet.bscscan.com/address/0xE40DedEC2956ef2dD77271f83eb7Be30a5F79dBf) |

| Step | Withdrawal #1: BLOCKED | Withdrawal #2: ALLOWED |
|---|---|---|
| Revenue sent by hand (0.001 tBNB) | [tx](https://testnet.bscscan.com/tx/0x615130d50ff0b29eabeb2540b653f71aee9f5999a60120a58eca613be91885bb) | [tx](https://testnet.bscscan.com/tx/0x27eb9fded41436bb82c6f5aae4be917dbbf3bdc12570863a3126e834e227d19c) |
| Team queues half the treasury | [tx](https://testnet.bscscan.com/tx/0x7dd1af39fceca65b064906b56655acd45c12471b2130115e851adc1f59260022) | [tx](https://testnet.bscscan.com/tx/0x05dcb073f325737609bd5c51b2133aaa67ff9defbf741a44e91fe370fbbc1852) |
| Sealed ballot, holder 1 (15,000 tokens) | [objects](https://testnet.bscscan.com/tx/0x3a5d426b5ec93146f406c6106bda6eddaf248ab13011c1527c592caf0d2213a6) | [no objection](https://testnet.bscscan.com/tx/0x233c63563a7e1082b3f0a9c6cd8d291ce1301dd91d5f927541af01af438562ee) |
| Sealed ballot, holder 2 (5,000 tokens) | [no objection](https://testnet.bscscan.com/tx/0x624689670aefd973d28286ab150ca29b0723e4c262da5319eadd1101e2a3c802) | [no objection](https://testnet.bscscan.com/tx/0xbb3185a8bd59108e5fa03257058610bb68d505950dd653a89dccae15cf2ee617) |
| Voting closed | [tx](https://testnet.bscscan.com/tx/0x5c77631ab2abe7acbfb8e26a28a0facba10e09697f42c8617c7eb74c30264371) | [tx](https://testnet.bscscan.com/tx/0x04d50f4d300ccb2cbdc0c0b30ffe64937fa4c931628decda2fecaf470f55ee6e) |
| Verdict published with proof | [blocked, nothing paid](https://testnet.bscscan.com/tx/0x22a0879bfae6322a06efbc53f90a6d82ed5b7c3765f7b46111cc7016edefb238) | [passed, 0.0009 tBNB paid](https://testnet.bscscan.com/tx/0x88789e2ef2e04a92bdcc7de4c2467c6b325c7ec9a784a4dac4082efedb01b94f) |

On chain the two ballots in withdrawal #1 look the same kind of call; the choice is encrypted. Both voters unlocked
their tokens and claimed a reward after each run. Full transaction lists: [blocked.log](blocked.log),
[allowed.log](allowed.log).

## Checked afterwards

- 31 transactions (deploy and both runs) read back from the chain: all succeeded.
- Vault state: withdrawal #1 is Blocked, #2 is Passed, treasury 0.0009 tBNB, nothing owed to voters.
- Cost to the shared wallet: 0.00297 tBNB net (0.00387 sent out, 0.0009 returned as the allowed payout).

## Runs filmed for the demo video (2026-12-26)

The same setup, run again from the web app: the ballots were cast through its buttons, each signed outside the
browser with a test key.

| Step | Withdrawal #3: BLOCKED | Withdrawal #4: ALLOWED |
|---|---|---|
| Team queues half the treasury | [tx](https://testnet.bscscan.com/tx/0xea0266d7fd7abb1b509c66d56f249af8828ef03a2fa70c9ac491b9f7b7c933e6) | [tx](https://testnet.bscscan.com/tx/0x8be7fc4f8df9a93f0213d2c623d85782e5f84cad54816b9ccbbd4d4b7cabcb0d) |
| Sealed ballot, holder 1 (15,000 tokens) | [objects](https://testnet.bscscan.com/tx/0xafc86adb58930c350dd84ee1ce8105b24799594ee09f4d1a4cf2cd2aed5509b3) | [no objection](https://testnet.bscscan.com/tx/0xf80ba1864736698de2aeca24cee3965660bd0e9b90562dde61e48714c1b5919e) |
| Sealed ballot, holder 2 (5,000 tokens) | [no objection](https://testnet.bscscan.com/tx/0x04734b4f7141468759c83cfa1af3dc374bc782985acc11021012b3a679352aba) | [no objection](https://testnet.bscscan.com/tx/0xa3c1f65f6ad3d775bbf75b5758018aa20f75f31e8a9b6a9c5b3b25787c0cec53) |
| Voting closed | [tx](https://testnet.bscscan.com/tx/0xb271b3be7f9391853ef32ef874c5602e15845d2fcf3f1f2401f8ff87d4e09035) | [tx](https://testnet.bscscan.com/tx/0x983f479a1b6aa0cace7416809564297d9b67da40707eb078eca773e96580e898) |
| Verdict published with proof | [blocked](https://testnet.bscscan.com/tx/0x4e4be5f27fa356f8fe9b0c6368da6af24af594a0e51a85bd6025f0713071d559) | [passed](https://testnet.bscscan.com/tx/0x5b421ca7985a89789b8052f4a75d70745b029f0075c11f3d3b597b451c6437c0) |
