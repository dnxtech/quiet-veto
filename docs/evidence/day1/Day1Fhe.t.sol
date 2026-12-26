// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {console2} from "forge-std/console2.sol";
import {LibClone} from "solady/utils/LibClone.sol";
import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

contract TallyProbe {
    euint64 internal tally;
    ebool public result;
    bool inited;

    function initialize() external {
        require(!inited);
        inited = true;
        FHE.setCoprocessor(ZamaConfig.getBscCoprocessorConfig());
    }

    function add(bool choice, uint64 weight) external {
        ebool c = FHE.asEbool(choice);
        tally = FHE.add(tally, FHE.select(c, FHE.asEuint64(weight), FHE.asEuint64(0)));
        FHE.allowThis(tally);
    }

    function close(uint64 threshold) external {
        result = FHE.ge(tally, threshold);
        FHE.allowThis(result);
        FHE.makePubliclyDecryptable(result);
    }

    function decryptable() external view returns (bool) {
        return FHE.isPubliclyDecryptable(result);
    }
}

contract Day1Fhe is Test {
    function test_clonedContractRunsFheOnBscTestnetFork() public {
        vm.createSelectFork(vm.envString("BSC_TESTNET_RPC_URL"));
        TallyProbe p = TallyProbe(LibClone.clone(address(new TallyProbe())));
        p.initialize();
        uint256 g = gasleft();
        p.add(true, 1000);
        console2.log("gas, first check-in FHE ops", g - gasleft());
        g = gasleft();
        p.add(false, 500);
        console2.log("gas, later check-in FHE ops", g - gasleft());
        p.close(900);
        assertTrue(p.decryptable(), "result not publicly decryptable");
        console2.logBytes32(ebool.unwrap(p.result()));
    }
}
