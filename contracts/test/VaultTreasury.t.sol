// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {QuietVetoVault} from "src/QuietVetoVault.sol";
import {VaultBase} from "./VaultBase.sol";

contract VaultTreasuryTest is VaultBase {
    function test_revenueSplitsBetweenTreasuryAndRewards() public {
        _fund(10 ether);
        assertEq(vault.treasury(), 9 ether);
        assertEq(vault.rewardPool(), 1 ether);
        vault.sync();
        assertEq(vault.treasury(), 9 ether, "sync is idempotent");
    }

    function test_queueReservesRewardAndOpensVoting() public {
        _fund(10 ether);
        uint256 id = _queue(5 ether);
        assertEq(id, 1);
        assertEq(uint256(vault.state(id)), uint256(QuietVetoVault.State.Voting));
        assertEq(vault.proposal(id).reward, 1 ether);
        assertEq(vault.rewardsOwed(), 1 ether);
        assertEq(vault.rewardPool(), 0);
        assertEq(vault.treasury(), 9 ether, "money stays until passed");
        assertEq(vault.proposal(id).threshold, 50_000 ether / 1e12);
    }

    function test_onlyCreatorQueues() public {
        _fund(10 ether);
        vm.expectRevert(QuietVetoVault.OnlyCreator.selector);
        vault.queueWithdrawal(payee, 1 ether, "x");
    }

    function test_queueRejectsBadAmounts() public {
        _fund(10 ether);
        vm.expectRevert(QuietVetoVault.BadAmount.selector);
        _queue(0);
        vm.expectRevert(QuietVetoVault.BadAmount.selector);
        _queue(9 ether + 1);
    }

    function test_onlyOneOpenProposal() public {
        _fund(10 ether);
        _queue(1 ether);
        vm.expectRevert(QuietVetoVault.ProposalOpen.selector);
        _queue(1 ether);
    }

    function test_initializeOnlyOnce() public {
        vm.expectRevert(QuietVetoVault.AlreadyInitialized.selector);
        vault.initialize(address(token), creator, QuietVetoVault.Params(500, 1000, PERIOD));
        QuietVetoVault impl = new QuietVetoVault();
        vm.expectRevert(QuietVetoVault.AlreadyInitialized.selector);
        impl.initialize(address(token), creator, QuietVetoVault.Params(500, 1000, PERIOD));
    }
}
