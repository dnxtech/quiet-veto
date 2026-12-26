// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {QuietVetoVault} from "src/QuietVetoVault.sol";
import {BallotBase} from "./VaultBallot.t.sol";

contract VaultResolveTest is BallotBase {
    uint256 internal id;

    function setUp() public override {
        super.setUp();
        _fund(10 ether);
        id = _queue(5 ether);
    }

    function _verdict(uint256 proposalId) internal returns (bool blocked, bytes memory proof) {
        vm.warp(vault.proposal(proposalId).votingEnds);
        vault.close(proposalId);
        (blocked, proof) = decryptPublicWithSignatures(vault.proposal(proposalId).blocked);
    }

    function _resolve(uint256 proposalId) internal returns (bool) {
        (bool blocked, bytes memory proof) = _verdict(proposalId);
        vault.finalize(proposalId, blocked, proof);
        return blocked;
    }

    function test_blocksWhenObjectionsReachThreshold() public {
        _cast(alice, id, 60_000 ether, true);
        _cast(carol, id, 100_000 ether, false);
        assertTrue(_resolve(id));
        assertEq(uint256(vault.state(id)), uint256(QuietVetoVault.State.Blocked));
        assertEq(vault.treasury(), 9 ether);
        assertEq(payee.balance, 0);
    }

    function test_passesBelowThresholdAndApprovalsDoNotCount() public {
        _cast(bob, id, 20_000 ether, true);
        _cast(carol, id, 100_000 ether, false);
        assertFalse(_resolve(id));
        assertEq(payee.balance, 5 ether);
        assertEq(vault.treasury(), 4 ether);
    }

    function test_passesWithNoBallots() public {
        assertFalse(_resolve(id));
        assertEq(payee.balance, 5 ether);
    }

    function test_cannotCloseWhileVoting() public {
        vm.expectRevert(QuietVetoVault.NotAwaitingClose.selector);
        vault.close(id);
    }

    function test_rejectsFlippedVerdict() public {
        _cast(alice, id, 60_000 ether, true);
        (bool blocked, bytes memory proof) = _verdict(id);
        vm.expectRevert();
        vault.finalize(id, !blocked, proof);
    }

    function test_rejectsProofFromAnotherProposal() public {
        // Both proposals get a ballot so their tallies, and therefore their verdict handles, differ.
        _cast(bob, id, 20_000 ether, false);
        (bool blocked, bytes memory oldProof) = _verdict(id);
        vault.finalize(id, blocked, oldProof);
        vm.warp(block.timestamp + PERIOD);
        uint256 next = _queue(1 ether);
        _cast(carol, next, 100_000 ether, false);
        vm.warp(vault.proposal(next).votingEnds);
        vault.close(next);
        vm.expectRevert();
        vault.finalize(next, blocked, oldProof);
    }

    function test_cooldownAfterResolution() public {
        _resolve(id);
        uint256 until = vault.nextQueueAt();
        vm.expectRevert(abi.encodeWithSelector(QuietVetoVault.CoolingDown.selector, until));
        _queue(1 ether);
        vm.warp(until);
        assertEq(_queue(1 ether), 2);
    }

    function test_expiredProposalMovesNothing() public {
        _cast(alice, id, 60_000 ether, false);
        (bool blocked, bytes memory proof) = _verdict(id);
        vm.warp(vault.proposal(id).votingEnds + 7 days);
        assertEq(uint256(vault.state(id)), uint256(QuietVetoVault.State.Expired));
        vm.expectRevert(QuietVetoVault.NotAwaitingProof.selector);
        vault.finalize(id, blocked, proof);
        assertEq(vault.treasury(), 9 ether);
        vm.prank(alice);
        vault.unlock(id);
        assertEq(token.balanceOf(alice), 60_000 ether);
    }
}
