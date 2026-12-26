// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {console2} from "forge-std/console2.sol";
import {IERC20} from "@openzeppelin/token/ERC20/IERC20.sol";
import {ClonesUpgradeable} from "@openzeppelin-contracts-upgradeable/proxy/ClonesUpgradeable.sol";

import {IPortal, IPortalTypes} from "src/flap/IPortal.sol";
import {Distribution} from "src/flap/Distribution.sol";
import {SplitVault} from "src/vault/SplitVault.sol";
import {SplitVaultFactory} from "src/vault/SplitVaultFactory.sol";

interface IRouterLike {
    function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256, address[] calldata, address, uint256)
        external
        payable;
    function swapExactTokensForETHSupportingFeeOnTransferTokens(uint256, uint256, address[] calldata, address, uint256)
        external;
}

interface ITaxTokenLike {
    function taxProcessor() external view returns (address);
}

interface ITaxProcessorLike {
    function dispatch() external;
    function marketQuoteBalance() external view returns (uint256);
}

interface IProxyAdminLike {
    function owner() external view returns (address);
}

/// Day-1 check: can a factory that Flap has never seen launch against the LIVE Portal state?
/// No admin impersonation, no unpause, no multiplier call in the positive tests.
contract Day1Unaudited is Test {
    address constant PORTAL = 0x000042108465206185A077Edc3F3fd2b49060000;
    address constant PROXY_ADMIN = 0x0000Ed588dfc01749C20bA69b5f8c77d706E0000;
    address constant TOKEN_IMPL = 0x7777c57ff7dc441c1715b2e36fa581c48B782222;
    address constant WBNB_TEST = 0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd;
    address constant ROUTER_TEST = 0xc9D63ddCB9549578057EAB6A83a543DdFEE2b8c3;
    address constant WBNB_MAIN = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;

    address creator = address(uint160(0xC0DE0001));
    address trader = address(uint160(0xC0DE0004));
    address alice = address(uint160(0xC0DE0002));
    uint256 saltStart;

    function _fork(string memory env) internal {
        vm.createSelectFork(vm.envString(env));
        vm.deal(creator, 100 ether);
        vm.deal(trader, 1000 ether);
    }

    function _salt() internal returns (bytes32 salt) {
        uint256 i = ++saltStart << 128;
        for (;; ++i) {
            salt = keccak256(abi.encode("qv-day1", i));
            if (uint16(uint160(ClonesUpgradeable.predictDeterministicAddress(TOKEN_IMPL, salt, PORTAL))) == 0x7777) {
                return salt;
            }
            assembly {
                mstore(0x40, 0x80)
            }
        }
    }

    function _params(address factory, uint256 poolQuote, bytes32 salt)
        internal
        view
        returns (IPortalTypes.CreateTaxTokenParams memory p)
    {
        SplitVault.Recipient[] memory r = new SplitVault.Recipient[](1);
        r[0] = SplitVault.Recipient({recipient: alice, bps: 10_000});
        IPortalTypes.FeeConfig[] memory fees = new IPortalTypes.FeeConfig[](1);
        fees[0] = IPortalTypes.FeeConfig({
            feeType: IPortalTypes.FeeSlotType.VAULT,
            bps: 10_000,
            configData: abi.encode(IPortalTypes.FeeConfigVault({vaultFactory: factory, vaultData: abi.encode(r)}))
        });
        p.name = "Quiet Veto Day1";
        p.symbol = "QVD1";
        p.meta = "bafkreig4y5nwb4izyilbbmiydumvkld446d4k7j4ohg3x3q2lfel3fo4yq";
        p.totalSupply = 1_000_000 ether;
        p.salt = salt;
        p.poolQuote = poolQuote;
        p.poolToken = 1_000_000 ether;
        p.buyTaxRate = 300;
        p.sellTaxRate = 500;
        p.taxDuration = 30 days;
        p.antiFarmerDuration = 1 days;
        p.feeConfigs = fees;
    }

    function launch(address factory, uint256 poolQuote) external returns (address token) {
        IPortalTypes.CreateTaxTokenParams memory p = _params(factory, poolQuote, _salt());
        Distribution memory d;
        IPortalTypes.CreatorBuyParams memory noBuy;
        vm.prank(creator);
        (token,) = IPortal(PORTAL).launchTaxTokenV2{value: poolQuote}(p, d, noBuy);
    }

    /// The claim under test.
    function test_testnet_unauditedFactoryLaunchesAndReceivesTax() public {
        _fork("BSC_TESTNET_RPC_URL");
        assertEq(block.chainid, 97);
        assertEq(IPortal(PORTAL).featureFlags() & 1, 0, "testnet creation is paused");
        console2.log("block", block.number);

        SplitVaultFactory factory = new SplitVaultFactory(WBNB_TEST);
        address token = this.launch(address(factory), 10 ether);
        (address vault, address vf) = IPortal(PORTAL).getLaunchVault(token);
        assertEq(vf, address(factory), "our factory is recorded");
        assertGt(vault.code.length, 0, "vault deployed");
        console2.log("token", token);
        console2.log("vault", vault);

        // Trade until tax is liquidated, dispatch, and check the vault is credited.
        vm.warp(block.timestamp + 1 days + 1);
        address proc = ITaxTokenLike(token).taxProcessor();
        address[] memory buy = new address[](2);
        buy[0] = WBNB_TEST;
        buy[1] = token;
        address[] memory sell = new address[](2);
        sell[0] = token;
        sell[1] = WBNB_TEST;
        vm.startPrank(trader);
        IRouterLike(ROUTER_TEST).swapExactETHForTokensSupportingFeeOnTransferTokens{value: 40 ether}(
            0, buy, trader, block.timestamp + 600
        );
        for (uint256 i; i < 80 && ITaxProcessorLike(proc).marketQuoteBalance() == 0; ++i) {
            IERC20(token).approve(ROUTER_TEST, type(uint256).max);
            uint256 before_ = trader.balance;
            IRouterLike(ROUTER_TEST).swapExactTokensForETHSupportingFeeOnTransferTokens(
                IERC20(token).balanceOf(trader) * 30 / 100, 0, sell, trader, block.timestamp + 600
            );
            IRouterLike(ROUTER_TEST).swapExactETHForTokensSupportingFeeOnTransferTokens{
                value: (trader.balance - before_) * 90 / 100
            }(0, buy, trader, block.timestamp + 600);
        }
        vm.stopPrank();
        ITaxProcessorLike(proc).dispatch();
        uint256 got = SplitVault(payable(vault)).claimable(alice);
        console2.log("vault revenue (wei)", got);
        assertGt(got, 0, "tax reached the vault");
    }

    /// Control: mainnet today refuses the same unaudited factory.
    function test_mainnet_control_unauditedRefused() public {
        _fork("BSC_RPC_URL");
        assertEq(block.chainid, 56);
        SplitVaultFactory factory = new SplitVaultFactory(WBNB_MAIN);
        try this.launch(address(factory), 10 ether) {
            revert("mainnet accepted an unaudited factory");
        } catch (bytes memory err) {
            console2.logBytes(err);
        }
    }
}

contract Day1Gate is Day1Unaudited {
    function test_gate_pausedByCaller() public {
        _fork("BSC_TESTNET_RPC_URL");
        SplitVaultFactory factory = new SplitVaultFactory(WBNB_TEST);
        address admin = IProxyAdminLike(PROXY_ADMIN).owner();
        vm.prank(admin);
        IPortal(PORTAL).setCreationPaused(true);
        console2.log("flags after pause", IPortal(PORTAL).featureFlags());
        address[3] memory callers = [creator, address(0x1111111111111111111111111111111111111aBc), address(new Caller())];
        for (uint256 k; k < 3; ++k) {
            creator = callers[k];
            vm.deal(creator, 100 ether);
            console2.log("caller", creator, creator.code.length);
            try this.launch(address(factory), 10 ether) returns (address) {
                console2.log("  accepted while paused");
            } catch (bytes memory err) {
                console2.log("  refused");
                console2.logBytes(err);
            }
        }
    }

    function test_gate_minimumSeedOneSalt() public {
        _fork("BSC_TESTNET_RPC_URL");
        SplitVaultFactory factory = new SplitVaultFactory(WBNB_TEST);
        bytes32 salt = _salt();
        uint256 lo = 0;
        uint256 hi = 10 ether;
        for (uint256 i; i < 20; ++i) {
            uint256 mid = (lo + hi) / 2;
            uint256 snap = vm.snapshot();
            try this.launchWith(address(factory), mid, salt) {
                hi = mid;
            } catch {
                lo = mid;
            }
            vm.revertTo(snap);
        }
        console2.log("min poolQuote, poolToken = totalSupply (wei)", hi);
        uint256 s2 = vm.snapshot();
        try this.launchWith(address(factory), lo, salt) {}
        catch (bytes memory err) {
            console2.logBytes(err);
        }
        vm.revertTo(s2);
    }

    function launchWith(address factory, uint256 poolQuote, bytes32 salt) external returns (address token) {
        IPortalTypes.CreateTaxTokenParams memory p = _params(factory, poolQuote, salt);
        Distribution memory d;
        IPortalTypes.CreatorBuyParams memory noBuy;
        vm.prank(creator);
        (token,) = IPortal(PORTAL).launchTaxTokenV2{value: poolQuote}(p, d, noBuy);
    }
}

contract Caller {
    receive() external payable {}
}

contract Day1Demo is Day1Unaudited {
    /// With the minimum seed, can a demo-sized tBNB budget push tax into the vault, and is a plain
    /// holder-to-vault transfer (the check-in lock) untaxed?
    function test_demo_smallBudgetAndUntaxedLock() public {
        _fork("BSC_TESTNET_RPC_URL");
        SplitVaultFactory factory = new SplitVaultFactory(WBNB_TEST);
        address token = this.launch(address(factory), 1.25 ether);
        (address vault,) = IPortal(PORTAL).getLaunchVault(token);
        address proc = ITaxTokenLike(token).taxProcessor();
        address[] memory buy = new address[](2);
        buy[0] = WBNB_TEST;
        buy[1] = token;
        address[] memory sell = new address[](2);
        sell[0] = token;
        sell[1] = WBNB_TEST;

        vm.deal(trader, 0.5 ether);
        vm.warp(block.timestamp + 1 days + 1);
        vm.startPrank(trader);
        IRouterLike(ROUTER_TEST).swapExactETHForTokensSupportingFeeOnTransferTokens{value: 0.4 ether}(
            0, buy, trader, block.timestamp + 600
        );
        uint256 bal = IERC20(token).balanceOf(trader);
        console2.log("bought, % of supply x100", bal * 10_000 / 1_000_000 ether);

        // lock / unlock path
        uint256 amt = bal / 4;
        IERC20(token).transfer(vault, amt);
        assertEq(IERC20(token).balanceOf(vault), amt, "transfer into vault was taxed");
        vm.stopPrank();
        vm.prank(vault);
        IERC20(token).transfer(alice, amt);
        assertEq(IERC20(token).balanceOf(alice), amt, "transfer out of vault was taxed");

        vm.startPrank(trader);
        IERC20(token).approve(ROUTER_TEST, type(uint256).max);
        uint256 rounds;
        for (; rounds < 20 && ITaxProcessorLike(proc).marketQuoteBalance() == 0; ++rounds) {
            uint256 before_ = trader.balance;
            IRouterLike(ROUTER_TEST).swapExactTokensForETHSupportingFeeOnTransferTokens(
                IERC20(token).balanceOf(trader) / 2, 0, sell, trader, block.timestamp + 600
            );
            IRouterLike(ROUTER_TEST).swapExactETHForTokensSupportingFeeOnTransferTokens{
                value: trader.balance - before_
            }(0, buy, trader, block.timestamp + 600);
        }
        vm.stopPrank();
        console2.log("round trips", rounds);
        ITaxProcessorLike(proc).dispatch();
        console2.log("vault revenue from a 0.5 tBNB trader (wei)", SplitVault(payable(vault)).claimable(alice));
        console2.log("trader tBNB left (wei)", trader.balance);
    }
}

contract Day1AntiFarmer is Day1Unaudited {
    function launchAf(address factory, uint32 af) external returns (address token) {
        IPortalTypes.CreateTaxTokenParams memory p = _params(factory, 1.25 ether, _salt());
        p.antiFarmerDuration = af;
        Distribution memory d;
        IPortalTypes.CreatorBuyParams memory noBuy;
        vm.prank(creator);
        (token,) = IPortal(PORTAL).launchTaxTokenV2{value: 1.25 ether}(p, d, noBuy);
    }

    function test_af_shortWindows() public {
        _fork("BSC_TESTNET_RPC_URL");
        SplitVaultFactory factory = new SplitVaultFactory(WBNB_TEST);
        uint32[3] memory afs = [uint32(0), uint32(60), uint32(600)];
        for (uint256 k; k < 3; ++k) {
            uint256 snap = vm.snapshot();
            try this.launchAf(address(factory), afs[k]) returns (address token) {
                (address vault,) = IPortal(PORTAL).getLaunchVault(token);
                address proc = ITaxTokenLike(token).taxProcessor();
                address[] memory buy = new address[](2);
                buy[0] = WBNB_TEST;
                buy[1] = token;
                address[] memory sell = new address[](2);
                sell[0] = token;
                sell[1] = WBNB_TEST;
                vm.warp(block.timestamp + afs[k] + 1);
                vm.deal(trader, 0.5 ether);
                vm.startPrank(trader);
                IRouterLike(ROUTER_TEST).swapExactETHForTokensSupportingFeeOnTransferTokens{value: 0.4 ether}(
                    0, buy, trader, block.timestamp + 600
                );
                IERC20(token).approve(ROUTER_TEST, type(uint256).max);
                for (uint256 r; r < 10 && ITaxProcessorLike(proc).marketQuoteBalance() == 0; ++r) {
                    uint256 before_ = trader.balance;
                    IRouterLike(ROUTER_TEST).swapExactTokensForETHSupportingFeeOnTransferTokens(
                        IERC20(token).balanceOf(trader) / 2, 0, sell, trader, block.timestamp + 600
                    );
                    IRouterLike(ROUTER_TEST).swapExactETHForTokensSupportingFeeOnTransferTokens{
                        value: trader.balance - before_
                    }(0, buy, trader, block.timestamp + 600);
                }
                vm.stopPrank();
                ITaxProcessorLike(proc).dispatch();
                console2.log("antiFarmer", afs[k], "vault wei", vault.balance);
            } catch (bytes memory err) {
                console2.log("antiFarmer refused", afs[k]);
                console2.logBytes(err);
            }
            vm.revertTo(snap);
        }
    }
}
