# Quiet Veto: architecture

```mermaid
flowchart LR
  subgraph BSC["BNB Smart Chain testnet"]
    Portal["Flap Pool Launch Portal"] -->|newVault| Factory["QuietVetoFactory (pl-v1)"]
    Factory -->|clone| Vault["QuietVetoVault"]
    Tax["Flap tax processor"] -->|BNB| Vault
    Vault --- FHEVM["Zama FHEVM host contracts"]
  end
  subgraph Browser["Holder's browser"]
    App["web/ app"] --> SDK["Zama SDK: encrypts the choice"]
  end
  subgraph Zama["Zama network"]
    Relayer["Relayer + Gateway"] --> KMS["Threshold KMS"]
  end
  SDK -->|encrypt| Relayer
  App -->|castBallot, close, finalize| Vault
  Vault -->|verdict handle made public| Relayer
  App -->|verdict + proof| Vault
```

The Flap launch path (Portal, tax processor) has run only on a local fork. In the live testnet demo a stand-in token
takes the launched token's place and BNB is sent to the vault by hand.

## One withdrawal

```mermaid
sequenceDiagram
  participant T as Team
  participant H as Holders
  participant V as Vault
  participant Z as Zama
  T->>V: queueWithdrawal(recipient, amount, reason)
  Note over V: threshold and reward pot fixed
  H->>Z: encrypt "object" or "no objection"
  H->>V: castBallot(tokens, ciphertext, proof)
  Note over V: tally = tally + select(choice, weight, 0), all encrypted
  Note over V: voting window ends
  H->>V: close()
  Note over V: blocked = tally >= threshold, marked publicly decryptable
  H->>Z: decrypt blocked
  H->>V: finalize(blocked, proof)
  alt not blocked
    V->>T: pays the withdrawal
  else blocked
    Note over V: BNB stays
  end
  H->>V: unlock() and claimReward()
```

## Contracts

| Contract | Holds | Key points |
|---|---|---|
| `QuietVetoVault` | BNB, locked tokens, the encrypted tally | No owner, upgrade or sweep. Pays only with a valid decryption proof of "not blocked" |
| `QuietVetoFactory` | nothing | Creates one vault per launch; rejects a launch unless all tax goes to the vault |
| `StandIn.sol` (demo only) | the stand-in token | Used until the Flap launch happens |

If no proof arrives, a proposal expires after 7 days and the BNB stays in the vault.

Privacy design, threats and limits: [privacy-model.md](privacy-model.md).
