// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {IPortal, IPortalTypes} from "src/flap/IPortal.sol";
import {Distribution} from "src/flap/Distribution.sol";
import {FlapLaunch} from "./FlapLaunch.sol";

/// Throwaway: prints the launch calldata for an already deployed factory. Sends nothing.
contract Calldata is Script {
    function run(address factory) external view {
        bytes memory vaultData = abi.encode(uint16(500), uint16(1000), uint32(10 minutes));
        bytes32 salt = FlapLaunch.mineSalt(keccak256(abi.encode(factory, block.timestamp)));
        IPortalTypes.CreateTaxTokenParams memory p = FlapLaunch.params(factory, salt, 1.25 ether, vaultData);
        Distribution memory d;
        IPortalTypes.CreatorBuyParams memory noBuy;
        console2.logBytes(abi.encodeCall(IPortal.launchTaxTokenV2, (p, d, noBuy)));
    }
}
