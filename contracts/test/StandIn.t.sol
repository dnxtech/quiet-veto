// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {QuietVetoVault} from "src/QuietVetoVault.sol";
import {StandInDeployer} from "src/demo/StandIn.sol";
import {VaultBase} from "./VaultBase.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract StandInTest is VaultBase {
    function test_deployGivesCallerTheSupplyAndAVaultOfTheirOwn() public {
        address implementation = address(new QuietVetoVault());
        StandInDeployer deployer = new StandInDeployer();

        vm.prank(creator);
        (address standIn, address v) = deployer.deploy(implementation, QuietVetoVault.Params(100, 1000, PERIOD));

        assertEq(IERC20(standIn).balanceOf(creator), 1_000_000 ether);
        QuietVetoVault made = QuietVetoVault(payable(v));
        assertEq(made.token(), standIn);
        assertEq(made.creator(), creator);
        (uint16 thresholdBps,,) = made.params();
        assertEq(thresholdBps, 100);
        vm.expectRevert(QuietVetoVault.AlreadyInitialized.selector);
        made.initialize(standIn, address(this), QuietVetoVault.Params(100, 1000, PERIOD));
    }
}
