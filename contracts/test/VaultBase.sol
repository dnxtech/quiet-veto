// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {QuietVetoVault} from "src/QuietVetoVault.sol";

contract MockToken is ERC20 {
    constructor() ERC20("Mock", "MOCK") {
        _mint(msg.sender, 1_000_000 ether);
    }
}

/// 1,000,000 supply and a 5% threshold: alice (6%) can block alone, bob (2%) cannot.
abstract contract VaultBase is TestFhevm {
    uint32 internal constant PERIOD = 10 minutes;

    MockToken internal token;
    QuietVetoVault internal vault;
    address internal creator = makeAddr("creator");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal payee = makeAddr("payee");

    function setUp() public virtual override {
        super.setUp();
        token = new MockToken();
        vault = QuietVetoVault(payable(Clones.clone(address(new QuietVetoVault()))));
        vault.initialize(address(token), creator, QuietVetoVault.Params(500, 1000, PERIOD));
        _give(alice, 60_000 ether);
        _give(bob, 20_000 ether);
        _give(carol, 100_000 ether);
    }

    function _give(address who, uint256 amount) internal {
        token.transfer(who, amount);
        vm.prank(who);
        token.approve(address(vault), type(uint256).max);
    }

    function _fund(uint256 amount) internal {
        vm.deal(address(this), amount);
        (bool ok,) = address(vault).call{value: amount}("");
        assertTrue(ok, "vault refused BNB");
        vault.sync();
    }

    function _queue(uint256 amount) internal returns (uint256) {
        vm.prank(creator);
        return vault.queueWithdrawal(payee, amount, "marketing");
    }
}
