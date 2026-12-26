// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {QuietVetoFactory} from "src/QuietVetoFactory.sol";
import {QuietVetoVault} from "src/QuietVetoVault.sol";
import {StandInDeployer} from "src/demo/StandIn.sol";

/// @notice Puts the veto on testnet without a Flap launch. Costs gas only.
///         Set FACTORY to reuse an already deployed factory's vault implementation.
contract StandInScript is Script {
    function run() external {
        require(block.chainid == 97, "testnet only");
        uint256 key = vm.envUint("DEPLOYER_PK");
        address existing = vm.envOr("FACTORY", address(0));

        vm.startBroadcast(key);
        QuietVetoFactory factory = existing == address(0) ? new QuietVetoFactory() : QuietVetoFactory(existing);
        StandInDeployer deployer = new StandInDeployer();
        (address token, address vault) =
            deployer.deploy(factory.implementation(), QuietVetoVault.Params(100, 1000, 10 minutes));
        vm.stopBroadcast();

        console2.log("FACTORY", address(factory));
        console2.log("TOKEN", token);
        console2.log("VAULT", vault);
    }
}
