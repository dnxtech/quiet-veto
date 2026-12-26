// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {Test} from "forge-std/Test.sol";
import {IPortalTypes} from "src/flap/IPortal.sol";
import {Distribution} from "src/flap/Distribution.sol";
import {DirectLaunchVaultFactoryBase} from "src/flap/DirectLaunchVaultFactoryBase.sol";
import {QuietVetoFactory} from "src/QuietVetoFactory.sol";
import {QuietVetoVault} from "src/QuietVetoVault.sol";

address constant HUB = address(0x4B0B);

contract HarnessFactory is QuietVetoFactory {
    function _getHub() internal pure override returns (address) {
        return HUB;
    }
}

contract FactoryTest is Test {
    HarnessFactory internal factory;
    address internal token = address(0x7777);
    address internal creator = address(0xC0DE);

    function setUp() public {
        factory = new HarnessFactory();
    }

    function _launch(uint16 vaultBps, address quote, bytes memory vaultData) internal view returns (bytes memory) {
        IPortalTypes.FeeConfig[] memory fees = new IPortalTypes.FeeConfig[](vaultBps == 10_000 ? 1 : 2);
        fees[0] = IPortalTypes.FeeConfig({
            feeType: IPortalTypes.FeeSlotType.VAULT,
            bps: vaultBps,
            configData: abi.encode(IPortalTypes.FeeConfigVault(address(factory), vaultData))
        });
        if (vaultBps != 10_000) {
            fees[1] = IPortalTypes.FeeConfig(IPortalTypes.FeeSlotType.DEFLATION, 10_000 - vaultBps, "");
        }
        IPortalTypes.CreateTaxTokenParams memory p;
        p.quoteToken = quote;
        p.feeConfigs = fees;
        Distribution memory d;
        return abi.encode(p, d);
    }

    function _data() internal pure returns (bytes memory) {
        return abi.encode(uint16(500), uint16(1000), uint32(10 minutes));
    }

    function _newVault(bytes memory launchParams) internal returns (address) {
        vm.prank(HUB);
        return factory.newVault(token, creator, 0, launchParams);
    }

    function test_createsInitializedClone() public {
        QuietVetoVault v = QuietVetoVault(payable(_newVault(_launch(10_000, address(0), _data()))));
        assertEq(v.token(), token);
        assertEq(v.creator(), creator);
        (uint16 threshold, uint16 reward, uint32 period) = v.params();
        assertEq(threshold, 500);
        assertEq(reward, 1000);
        assertEq(period, 10 minutes);
        assertEq(factory.factorySpecVersion(), "pl-v1");
    }

    function test_onlyHub() public {
        bytes memory launchParams = _launch(10_000, address(0), _data());
        vm.expectRevert(abi.encodeWithSelector(DirectLaunchVaultFactoryBase.NotHub.selector, address(this)));
        factory.newVault(token, creator, 0, launchParams);
    }

    function test_rejectsTaxLeakingPastTheVault() public {
        bytes memory launchParams = _launch(9000, address(0), _data());
        vm.expectRevert(QuietVetoFactory.TaxMustGoToVault.selector);
        _newVault(launchParams);
    }

    function test_rejectsErc20Quote() public {
        bytes memory launchParams = _launch(10_000, address(0xBEEF), _data());
        vm.expectRevert(
            abi.encodeWithSelector(DirectLaunchVaultFactoryBase.UnsupportedQuoteToken.selector, address(0xBEEF))
        );
        _newVault(launchParams);
    }

    function test_rejectsBadParams() public {
        bytes memory short = _launch(10_000, address(0), abi.encode(uint16(500)));
        vm.expectRevert(DirectLaunchVaultFactoryBase.InvalidVaultData.selector);
        _newVault(short);
        bytes memory tooLow =
            _launch(10_000, address(0), abi.encode(uint16(1), uint16(1000), uint32(10 minutes)));
        vm.expectRevert(QuietVetoVault.BadParams.selector);
        _newVault(tooLow);
    }

    function test_noUpgradePath() public {
        vm.expectRevert(QuietVetoFactory.Immutable.selector);
        factory.upgradeVaultImplementation(address(1));
    }
}
