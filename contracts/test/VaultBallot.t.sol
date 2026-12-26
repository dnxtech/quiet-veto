// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {externalEbool} from "encrypted-types/EncryptedTypes.sol";
import {QuietVetoVault} from "src/QuietVetoVault.sol";
import {VaultBase} from "./VaultBase.sol";

abstract contract BallotBase is VaultBase {
    function _cast(address who, uint256 id, uint256 amount, bool object) internal {
        (externalEbool enc, bytes memory proof) = encryptBool(object, address(vault), who);
        vm.prank(who);
        vault.castBallot(id, amount, enc, proof);
    }
}

contract VaultBallotTest is BallotBase {
    uint256 internal id;

    function setUp() public override {
        super.setUp();
        _fund(10 ether);
        id = _queue(5 ether);
    }

    function test_ballotLocksTokensAndRecordsVoter() public {
        _cast(alice, id, 60_000 ether, true);
        assertEq(token.balanceOf(address(vault)), 60_000 ether);
        assertEq(vault.ballotOf(id, alice).amount, 60_000 ether);
        assertEq(vault.proposal(id).totalWeight, 60_000 ether / 1e12);
        assertEq(vault.proposal(id).ballots, 1);
        assertEq(vault.votersOf(id)[0], alice);
    }

    function test_oneBallotPerAddress() public {
        _cast(alice, id, 1 ether, true);
        (externalEbool enc, bytes memory proof) = encryptBool(false, address(vault), alice);
        vm.prank(alice);
        vm.expectRevert(QuietVetoVault.AlreadyVoted.selector);
        vault.castBallot(id, 1 ether, enc, proof);
    }

    function test_rejectsDustAndLateBallots() public {
        (externalEbool enc, bytes memory proof) = encryptBool(true, address(vault), alice);
        vm.prank(alice);
        vm.expectRevert(QuietVetoVault.DustBallot.selector);
        vault.castBallot(id, 1e11, enc, proof);
        vm.warp(vault.proposal(id).votingEnds);
        vm.prank(alice);
        vm.expectRevert(QuietVetoVault.NotVoting.selector);
        vault.castBallot(id, 1 ether, enc, proof);
    }

    function test_tokensStayLockedUntilVotingEnds() public {
        _cast(alice, id, 60_000 ether, true);
        vm.prank(alice);
        vm.expectRevert(QuietVetoVault.StillVoting.selector);
        vault.unlock(id);
        vm.warp(vault.proposal(id).votingEnds);
        vm.prank(alice);
        vault.unlock(id);
        assertEq(token.balanceOf(alice), 60_000 ether);
        vm.prank(alice);
        vm.expectRevert(QuietVetoVault.NothingToUnlock.selector);
        vault.unlock(id);
    }

    function test_rewardSplitsByWeightWhateverTheChoice() public {
        _cast(alice, id, 60_000 ether, true);
        _cast(bob, id, 20_000 ether, false);
        vm.warp(vault.proposal(id).votingEnds);
        vm.prank(alice);
        vault.claimReward(id);
        vm.prank(bob);
        vault.claimReward(id);
        assertEq(alice.balance, 0.75 ether);
        assertEq(bob.balance, 0.25 ether);
        assertEq(vault.rewardsOwed(), 0);
        vm.prank(bob);
        vm.expectRevert(QuietVetoVault.NothingToClaim.selector);
        vault.claimReward(id);
    }

    function test_potWithNoVotersRollsOver() public {
        vm.warp(vault.proposal(id).votingEnds + 7 days + PERIOD);
        uint256 next = _queue(1 ether);
        assertEq(vault.proposal(next).reward, 1 ether);
        assertEq(vault.rewardsOwed(), 1 ether);
    }
}
