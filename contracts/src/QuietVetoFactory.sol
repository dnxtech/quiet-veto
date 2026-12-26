// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {DirectLaunchVaultFactoryBase} from "src/flap/DirectLaunchVaultFactoryBase.sol";
import {IPortalTypes} from "src/flap/IPortal.sol";
import {Distribution} from "src/flap/Distribution.sol";
import {VaultDataSchema, FieldDescriptor, FactoryPolicy} from "src/flap/IVaultSchemas.sol";
import {QuietVetoVault} from "src/QuietVetoVault.sol";

/// @notice Flap Pool Launch ("pl-v1") factory for Quiet Veto vaults.
contract QuietVetoFactory is DirectLaunchVaultFactoryBase {
    address public immutable implementation;

    event QuietVetoVaultCreated(address indexed token, address indexed creator, address vault);

    error TaxMustGoToVault();
    error Immutable();

    constructor() {
        implementation = address(new QuietVetoVault());
    }

    function newVault(address token, address creator, uint8 launchKind, bytes calldata launchParams)
        external
        override
        onlyHub
        returns (address vault)
    {
        (IPortalTypes.CreateTaxTokenParams memory p, Distribution memory d, bytes memory vaultData) =
            _validateLaunch(token, creator, launchKind, launchParams);
        _requireNoReserveDistribution(d);
        _requireAllTax(p);
        if (vaultData.length != 96) revert InvalidVaultData();
        vault = Clones.cloneDeterministic(implementation, bytes32(uint256(uint160(token))));
        QuietVetoVault(payable(vault)).initialize(token, creator, abi.decode(vaultData, (QuietVetoVault.Params)));
        emit QuietVetoVaultCreated(token, creator, vault);
    }

    /// @dev Any tax share that skips the vault would skip the veto, so require all of it.
    function _requireAllTax(IPortalTypes.CreateTaxTokenParams memory p) private view {
        for (uint256 i; i < p.feeConfigs.length; ++i) {
            IPortalTypes.FeeConfig memory f = p.feeConfigs[i];
            if (f.feeType != IPortalTypes.FeeSlotType.VAULT || f.bps != 10_000) continue;
            IPortalTypes.FeeConfigVault memory v = abi.decode(f.configData, (IPortalTypes.FeeConfigVault));
            if (v.vaultFactory == address(this)) return;
        }
        revert TaxMustGoToVault();
    }

    function isQuoteTokenSupported(address quoteToken) public pure override returns (bool) {
        return quoteToken == address(0);
    }

    function vaultDataSchema() public pure override returns (VaultDataSchema memory schema) {
        schema.description = "Quiet Veto: threshold to block, share of tax paid to voters, voting time.";
        schema.fields = new FieldDescriptor[](3);
        schema.fields[0] = FieldDescriptor("thresholdBps", "uint16", "Objecting share of supply that blocks (50-2000)", 0);
        schema.fields[1] = FieldDescriptor("rewardBps", "uint16", "Share of tax paid to voters (100-5000)", 0);
        schema.fields[2] = FieldDescriptor("votingPeriod", "uint32", "Voting time in seconds (600-1209600)", 0);
    }

    function tokenCreationPolicies() public pure override returns (FactoryPolicy[] memory) {
        return new FactoryPolicy[](0);
    }

    function upgradeVaultImplementation(address) external pure override {
        revert Immutable();
    }
}
