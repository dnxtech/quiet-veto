// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {QuietVetoVault} from "src/QuietVetoVault.sol";

/// Throwaway live-check scaffolding. Stands in for the Flap token and Portal.
contract CheckToken is ERC20 {
    constructor() ERC20("Check", "CHK") {
        _mint(msg.sender, 1_000_000 ether);
    }
}

contract CloneHarness {
    event Made(address vault);

    function make(address impl, address token, address creator, QuietVetoVault.Params calldata p) external {
        address v = Clones.clone(impl);
        QuietVetoVault(payable(v)).initialize(token, creator, p);
        emit Made(v);
    }
}
