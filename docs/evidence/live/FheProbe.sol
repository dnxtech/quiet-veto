// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {FHE, ebool, externalEbool} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// Throwaway: proves encrypt -> compute -> public decrypt -> verify works live on chain 97.
contract FheProbe {
    ebool public result;
    bool public cleared;

    constructor() {
        FHE.setCoprocessor(ZamaConfig.getBscCoprocessorConfig());
    }

    function submit(externalEbool choice, bytes calldata inputProof) external {
        result = FHE.not(FHE.not(FHE.fromExternal(choice, inputProof)));
        FHE.allowThis(result);
        FHE.makePubliclyDecryptable(result);
    }

    function finalize(bool value, bytes calldata decryptionProof) external {
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = ebool.unwrap(result);
        FHE.checkSignatures(handles, abi.encode(value), decryptionProof);
        cleared = value;
    }
}
