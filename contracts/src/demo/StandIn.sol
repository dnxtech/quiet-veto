// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {QuietVetoVault} from "src/QuietVetoVault.sol";

/// @notice Demo only. A plain ERC20 standing in for a Flap launch token, so the veto can be shown
///         on testnet without the launch's seed liquidity. It has no tax: revenue is sent by hand.
contract StandInToken is ERC20 {
    constructor(address holder) ERC20("Quiet Veto Stand-in", "STANDIN") {
        _mint(holder, 1_000_000 ether);
    }
}

/// @notice Deploys a stand-in token and a vault clone for the caller in one transaction,
///         so nobody else can initialize the clone first.
contract StandInDeployer {
    event StandIn(address token, address vault);

    function deploy(address implementation, QuietVetoVault.Params calldata params_)
        external
        returns (address token, address vault)
    {
        token = address(new StandInToken(msg.sender));
        vault = Clones.clone(implementation);
        QuietVetoVault(payable(vault)).initialize(token, msg.sender, params_);
        emit StandIn(token, vault);
    }
}
