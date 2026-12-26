// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {IPortal, IPortalTypes} from "src/flap/IPortal.sol";
import {Distribution} from "src/flap/Distribution.sol";
import {QuietVetoFactory} from "src/QuietVetoFactory.sol";
import {FlapLaunch} from "./FlapLaunch.sol";

/// @notice Set FACTORY to launch from an already deployed factory, and SEED_WEI to seed less than the
///         default. A smaller seed only passes if Flap has lowered that factory's liquidity floor.
contract Launch is Script {
    function run() external {
        require(block.chainid == 97, "testnet only");
        uint256 key = vm.envUint("DEPLOYER_PK");
        bytes memory vaultData = abi.encode(uint16(100), uint16(1000), uint32(10 minutes));
        bytes32 salt = FlapLaunch.mineSalt(keccak256(abi.encode(vm.addr(key), block.timestamp)));
        address existing = vm.envOr("FACTORY", address(0));
        uint256 seed = vm.envOr("SEED_WEI", uint256(1.25 ether));

        vm.startBroadcast(key);
        QuietVetoFactory factory = existing == address(0) ? new QuietVetoFactory() : QuietVetoFactory(existing);
        IPortalTypes.CreateTaxTokenParams memory p =
            FlapLaunch.params(address(factory), salt, seed, vaultData);
        Distribution memory d;
        IPortalTypes.CreatorBuyParams memory noBuy;
        (address token,) = IPortal(FlapLaunch.PORTAL).launchTaxTokenV2{value: seed}(p, d, noBuy);
        vm.stopBroadcast();

        (address vault,) = IPortal(FlapLaunch.PORTAL).getLaunchVault(token);
        console2.log("FACTORY", address(factory));
        console2.log("TOKEN", token);
        console2.log("VAULT", vault);
    }
}
