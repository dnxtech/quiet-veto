// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {Test} from "forge-std/Test.sol";
import {console2} from "forge-std/console2.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPortal, IPortalTypes} from "src/flap/IPortal.sol";
import {Distribution} from "src/flap/Distribution.sol";
import {QuietVetoFactory} from "src/QuietVetoFactory.sol";
import {QuietVetoVault} from "src/QuietVetoVault.sol";
import {FlapLaunch} from "script/FlapLaunch.sol";

interface IRouter {
    function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256, address[] calldata, address, uint256)
        external
        payable;
    function swapExactTokensForETHSupportingFeeOnTransferTokens(
        uint256,
        uint256,
        address[] calldata,
        address,
        uint256
    ) external;
}

interface ITaxToken {
    function taxProcessor() external view returns (address);
}

interface ITaxProcessor {
    function dispatch() external;
    function marketQuoteBalance() external view returns (uint256);
}

contract LaunchForkTest is Test {
    address internal creator = address(uint160(0xC0DE0001));
    address internal trader = address(uint160(0xC0DE0004));

    function setUp() public {
        string memory rpc = vm.envOr("BSC_TESTNET_RPC_URL", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpc);
        require(block.chainid == 97, "expected BSC testnet");
        vm.deal(creator, 2 ether);
        vm.deal(trader, 0.5 ether);
    }

    function test_launchTradeAndQueue() public {
        console2.log("LOCAL FORK of BSC testnet, copied at block", block.number);
        console2.log("A simulation: no address or transaction below exists on any live chain.");
        QuietVetoFactory factory = new QuietVetoFactory();
        IPortalTypes.CreateTaxTokenParams memory p = FlapLaunch.params(
            address(factory),
            FlapLaunch.mineSalt("fork-test"),
            1.25 ether,
            abi.encode(uint16(500), uint16(1000), uint32(10 minutes))
        );
        Distribution memory d;
        IPortalTypes.CreatorBuyParams memory noBuy;
        vm.prank(creator);
        (address token,) = IPortal(FlapLaunch.PORTAL).launchTaxTokenV2{value: 1.25 ether}(p, d, noBuy);
        (address vaultAddr, address recorded) = IPortal(FlapLaunch.PORTAL).getLaunchVault(token);
        assertEq(recorded, address(factory));
        QuietVetoVault vault = QuietVetoVault(payable(vaultAddr));
        assertEq(vault.creator(), creator);
        console2.log("1. [fork] launched through the Flap Portal code, token", token);
        console2.log("   [fork] the factory made this vault", vaultAddr);

        vm.warp(block.timestamp + 61);
        _trade(token);
        ITaxProcessor(ITaxToken(token).taxProcessor()).dispatch();
        vault.sync();
        assertGt(vault.treasury(), 0, "tax reached the treasury");
        assertGt(vault.rewardPool(), 0, "tax reached the reward pool");
        console2.log("2. [fork] tax from simulated trades, vetoable treasury (wei)", vault.treasury());
        console2.log("   [fork] ballot reward pool (wei)", vault.rewardPool());

        uint256 half = vault.treasury() / 2;
        vm.prank(creator);
        uint256 id = vault.queueWithdrawal(creator, half, "marketing");
        console2.log("3. [fork] the team queued a withdrawal (wei)", half);
        vm.warp(vault.proposal(id).votingEnds);
        vault.close(id);
        assertEq(uint256(vault.state(id)), uint256(QuietVetoVault.State.AwaitingProof));
        console2.log("4. [fork] voting window skipped forward and closed, with no ballots cast here");
        console2.log("   a fork cannot decrypt, so sealed ballots and verdicts are shown live on testnet");
    }

    function _trade(address token) internal {
        address[] memory buy = new address[](2);
        buy[0] = FlapLaunch.WBNB;
        buy[1] = token;
        address[] memory sell = new address[](2);
        sell[0] = token;
        sell[1] = FlapLaunch.WBNB;
        ITaxProcessor proc = ITaxProcessor(ITaxToken(token).taxProcessor());
        IRouter router = IRouter(FlapLaunch.ROUTER);
        vm.startPrank(trader);
        router.swapExactETHForTokensSupportingFeeOnTransferTokens{value: 0.4 ether}(
            0, buy, trader, block.timestamp + 600
        );
        IERC20(token).approve(FlapLaunch.ROUTER, type(uint256).max);
        for (uint256 i; i < 10 && proc.marketQuoteBalance() == 0; ++i) {
            uint256 before_ = trader.balance;
            router.swapExactTokensForETHSupportingFeeOnTransferTokens(
                IERC20(token).balanceOf(trader) / 2, 0, sell, trader, block.timestamp + 600
            );
            router.swapExactETHForTokensSupportingFeeOnTransferTokens{value: trader.balance - before_}(
                0, buy, trader, block.timestamp + 600
            );
        }
        vm.stopPrank();
    }
}
