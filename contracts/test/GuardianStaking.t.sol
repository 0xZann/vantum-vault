// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {TestVNTM} from "../src/TestVNTM.sol";
import {GuardianStaking} from "../src/GuardianStaking.sol";

contract GuardianStakingTest is Test {
    TestVNTM token;
    GuardianStaking staking;

    address treasury = makeAddr("treasury");
    address alice = makeAddr("alice"); // guardian
    address bob = makeAddr("bob"); // guardian
    address carol = makeAddr("carol"); // vault owner
    address dave = makeAddr("dave"); // reporter

    uint256 constant MIN = 1_000 ether;
    uint64 constant UNBOND = 7 days;
    uint64 constant WINDOW = 1 days;
    uint16 constant FEE_BPS = 1_000; // 10%
    uint16 constant PENALTY_BPS = 500; // 5%
    uint16 constant REPORTER_BPS = 5_000; // half to the reporter, half burned
    bytes constant KEY = hex"a1b2c3d4";
    address constant BURN = 0x000000000000000000000000000000000000dEaD;

    function setUp() public {
        token = new TestVNTM();
        staking = new GuardianStaking(token, MIN, UNBOND, WINDOW, FEE_BPS, PENALTY_BPS, REPORTER_BPS, treasury);
        address[3] memory users = [alice, bob, carol];
        for (uint256 i; i < users.length; i++) {
            vm.prank(users[i]);
            token.faucet();
            vm.prank(users[i]);
            token.approve(address(staking), type(uint256).max);
        }
    }

    function _register(address who, uint256 amount) internal {
        vm.prank(who);
        staking.register(amount, KEY);
    }

    function _guard(address guardian, address owner) internal {
        vm.prank(owner);
        staking.assignGuardian(guardian);
    }

    // --- deployment --------------------------------------------------------------

    function test_ConstructorBounds() public {
        vm.expectRevert(GuardianStaking.InvalidParam.selector);
        new GuardianStaking(token, 0, UNBOND, WINDOW, FEE_BPS, PENALTY_BPS, REPORTER_BPS, treasury);
        vm.expectRevert(GuardianStaking.InvalidParam.selector);
        new GuardianStaking(token, MIN, 61 days, WINDOW, FEE_BPS, PENALTY_BPS, REPORTER_BPS, treasury);
        vm.expectRevert(GuardianStaking.InvalidParam.selector);
        new GuardianStaking(token, MIN, UNBOND, 59 minutes, FEE_BPS, PENALTY_BPS, REPORTER_BPS, treasury);
        vm.expectRevert(GuardianStaking.InvalidParam.selector);
        new GuardianStaking(token, MIN, UNBOND, WINDOW, 2_001, PENALTY_BPS, REPORTER_BPS, treasury);
        vm.expectRevert(GuardianStaking.InvalidParam.selector);
        new GuardianStaking(token, MIN, UNBOND, WINDOW, FEE_BPS, 0, REPORTER_BPS, treasury);
        vm.expectRevert(GuardianStaking.InvalidParam.selector);
        new GuardianStaking(token, MIN, UNBOND, WINDOW, FEE_BPS, 2_001, REPORTER_BPS, treasury);
        vm.expectRevert(GuardianStaking.InvalidParam.selector);
        new GuardianStaking(token, MIN, UNBOND, WINDOW, FEE_BPS, PENALTY_BPS, 10_001, treasury);
        vm.expectRevert(GuardianStaking.ZeroAddress.selector);
        new GuardianStaking(token, MIN, UNBOND, WINDOW, FEE_BPS, PENALTY_BPS, REPORTER_BPS, address(0));
    }

    // --- faucet --------------------------------------------------------------------

    function test_FaucetCooldown() public {
        vm.prank(alice);
        vm.expectRevert();
        token.faucet();
        vm.warp(block.timestamp + 1 days);
        vm.prank(alice);
        token.faucet();
        assertEq(token.balanceOf(alice), 20_000 ether);
    }

    // --- register ------------------------------------------------------------------

    function test_Register() public {
        _register(alice, MIN);
        GuardianStaking.Guardian memory g = staking.getGuardian(alice);
        assertEq(g.stake, MIN);
        assertEq(uint8(g.status), uint8(GuardianStaking.Status.Active));
        assertEq(g.kemKeyHash, keccak256(KEY));
        assertTrue(staking.isEligible(alice));
        assertEq(staking.guardianCount(), 1);
        assertEq(token.balanceOf(address(staking)), MIN);
    }

    function test_RegisterReverts() public {
        vm.prank(alice);
        vm.expectRevert(GuardianStaking.BelowMinStake.selector);
        staking.register(MIN - 1, KEY);

        vm.prank(alice);
        vm.expectRevert(GuardianStaking.EmptyKey.selector);
        staking.register(MIN, "");

        _register(alice, MIN);
        vm.prank(alice);
        vm.expectRevert(GuardianStaking.AlreadyRegistered.selector);
        staking.register(MIN, KEY);
    }

    // --- stake, key, heartbeat -------------------------------------------------------

    function test_AddStakeAndRotateKey() public {
        _register(alice, MIN);
        vm.startPrank(alice);
        staking.addStake(500 ether);
        staking.rotateKemKey(hex"ff");
        vm.stopPrank();
        GuardianStaking.Guardian memory g = staking.getGuardian(alice);
        assertEq(g.stake, MIN + 500 ether);
        assertEq(g.kemKeyHash, keccak256(hex"ff"));
    }

    function test_EligibilityNeedsHeartbeat() public {
        _register(alice, MIN);
        vm.warp(block.timestamp + WINDOW + 1);
        assertFalse(staking.isEligible(alice));
        vm.prank(alice);
        staking.heartbeat();
        assertTrue(staking.isEligible(alice));
    }

    function test_HeartbeatRevertsIfNotActive() public {
        vm.prank(alice);
        vm.expectRevert(GuardianStaking.NotActive.selector);
        staking.heartbeat();
    }

    // --- assignment ------------------------------------------------------------------

    function test_AssignReleaseAndResign() public {
        _register(alice, MIN);
        _guard(alice, carol);
        assertEq(staking.guardianOf(carol), alice);
        assertEq(staking.getGuardian(alice).assigned, 1);

        vm.prank(carol);
        staking.releaseGuardian();
        assertEq(staking.guardianOf(carol), address(0));
        assertEq(staking.getGuardian(alice).assigned, 0);

        _guard(alice, carol);
        vm.prank(alice);
        staking.resign(carol);
        assertEq(staking.guardianOf(carol), address(0));
        assertEq(staking.getGuardian(alice).assigned, 0);
    }

    function test_AssignReverts() public {
        _register(alice, MIN);
        vm.prank(alice);
        vm.expectRevert(GuardianStaking.CannotGuardSelf.selector);
        staking.assignGuardian(alice);

        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(GuardianStaking.NotEligible.selector, bob));
        staking.assignGuardian(bob);

        _guard(alice, carol);
        _register(bob, MIN);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(GuardianStaking.AlreadyHasGuardian.selector, alice));
        staking.assignGuardian(bob);

        vm.prank(bob);
        vm.expectRevert(GuardianStaking.NotYourVault.selector);
        staking.resign(carol);
    }

    function test_CannotAssignStaleGuardian() public {
        _register(alice, MIN);
        vm.warp(block.timestamp + WINDOW + 1);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(GuardianStaking.NotEligible.selector, alice));
        staking.assignGuardian(alice);
    }

    // --- fees --------------------------------------------------------------------------

    function test_PayFeeSplits() public {
        _register(alice, MIN);
        _guard(alice, carol);
        uint256 aliceBefore = token.balanceOf(alice);
        vm.prank(carol);
        staking.payFee(100 ether);
        assertEq(token.balanceOf(treasury), 10 ether);
        assertEq(token.balanceOf(alice) - aliceBefore, 90 ether);
    }

    function test_PayFeeNeedsGuardian() public {
        vm.prank(carol);
        vm.expectRevert(GuardianStaking.NoGuardian.selector);
        staking.payFee(1 ether);
    }

    // --- unbond and withdraw, no approval needed -----------------------------------------

    function test_PartialUnbondMustKeepMin() public {
        _register(alice, MIN + 100 ether);
        vm.prank(alice);
        vm.expectRevert(GuardianStaking.BelowMinStake.selector);
        staking.requestUnbond(200 ether);

        vm.prank(alice);
        staking.requestUnbond(100 ether);
        GuardianStaking.Guardian memory g = staking.getGuardian(alice);
        assertEq(g.stake, MIN);
        assertEq(g.unbonding, 100 ether);
        assertTrue(staking.isEligible(alice));
    }

    function test_FullUnbondBlockedWhileGuardingUntilResign() public {
        _register(alice, MIN);
        _guard(alice, carol);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GuardianStaking.StillAssigned.selector, uint32(1)));
        staking.requestUnbond(MIN);

        vm.startPrank(alice);
        staking.resign(carol);
        staking.requestUnbond(MIN);
        vm.stopPrank();
        assertEq(uint8(staking.getGuardian(alice).status), uint8(GuardianStaking.Status.Unbonding));
    }

    function test_FullExitAndReRegister() public {
        _register(alice, MIN);
        vm.prank(alice);
        staking.requestUnbond(MIN);
        assertFalse(staking.isEligible(alice));

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GuardianStaking.StillLocked.selector, block.timestamp + UNBOND));
        staking.withdraw();

        vm.warp(block.timestamp + UNBOND);
        uint256 before = token.balanceOf(alice);
        vm.prank(alice);
        staking.withdraw();
        assertEq(token.balanceOf(alice) - before, MIN);
        assertEq(uint8(staking.getGuardian(alice).status), uint8(GuardianStaking.Status.None));

        _register(alice, MIN);
        assertEq(staking.guardianCount(), 1);
        assertTrue(staking.isEligible(alice));
    }

    function test_WithdrawNothing() public {
        vm.prank(alice);
        vm.expectRevert(GuardianStaking.NothingToWithdraw.selector);
        staking.withdraw();
    }

    // --- automatic penalty -----------------------------------------------------------------

    function test_ReportNeedsLateGuardianWithVaults() public {
        _register(alice, MIN);
        vm.warp(block.timestamp + WINDOW + 1);
        assertFalse(staking.isPenalizable(alice)); // late but guards nothing
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(GuardianStaking.NotPenalizable.selector, alice));
        staking.reportMissedHeartbeat(alice);

        vm.prank(alice);
        staking.heartbeat();
        _guard(alice, carol);
        vm.warp(block.timestamp + WINDOW);
        assertFalse(staking.isPenalizable(alice)); // exactly on the edge is fine
        vm.warp(block.timestamp + 1);
        assertTrue(staking.isPenalizable(alice));
    }

    function test_ReportPaysReporterAndBurns() public {
        _register(alice, 2_000 ether);
        _guard(alice, carol);
        vm.warp(block.timestamp + WINDOW + 1);

        vm.prank(dave);
        staking.reportMissedHeartbeat(alice);
        // 5% of 2,000 = 100: 50 to dave, 50 burned
        assertEq(token.balanceOf(dave), 50 ether);
        assertEq(token.balanceOf(BURN), 50 ether);
        assertEq(staking.getGuardian(alice).stake, 1_900 ether);
        assertEq(token.balanceOf(treasury), 0); // the provider earns nothing from penalties
    }

    function test_ReportOncePerWindow() public {
        _register(alice, 2_000 ether);
        _guard(alice, carol);
        vm.warp(block.timestamp + WINDOW + 1);
        vm.prank(dave);
        staking.reportMissedHeartbeat(alice);

        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(GuardianStaking.NotPenalizable.selector, alice));
        staking.reportMissedHeartbeat(alice);

        vm.warp(block.timestamp + WINDOW + 1);
        vm.prank(dave);
        staking.reportMissedHeartbeat(alice); // 5% of 1,900 = 95, half is 47.5
        assertEq(token.balanceOf(dave), 50 ether + 47.5 ether);
    }

    function test_HeartbeatStopsFurtherPenalties() public {
        _register(alice, 2_000 ether);
        _guard(alice, carol);
        vm.warp(block.timestamp + WINDOW + 1);
        vm.prank(dave);
        staking.reportMissedHeartbeat(alice);
        vm.prank(alice);
        staking.heartbeat();
        vm.warp(block.timestamp + WINDOW);
        assertFalse(staking.isPenalizable(alice));
    }

    function test_PenaltyReachesUnbondingTokens() public {
        _register(alice, 2_000 ether);
        _guard(alice, carol);
        vm.prank(alice);
        staking.requestUnbond(1_000 ether);
        vm.warp(block.timestamp + WINDOW + 1);

        vm.prank(dave);
        staking.reportMissedHeartbeat(alice); // 5% of 2,000 = 100, from stake first
        GuardianStaking.Guardian memory g = staking.getGuardian(alice);
        assertEq(g.stake, 900 ether);
        assertEq(g.unbonding, 1_000 ether);
        assertFalse(staking.isEligible(alice));
    }

    function test_EligibleAndPenalizablePages() public {
        _register(alice, MIN);
        _register(bob, MIN);
        _guard(alice, carol);
        vm.warp(block.timestamp + WINDOW + 1);
        vm.prank(bob);
        staking.heartbeat();
        address[] memory ok = staking.eligibleGuardians(0, 10);
        assertEq(ok.length, 1);
        assertEq(ok[0], bob);
        address[] memory late = staking.penalizableGuardians(0, 10);
        assertEq(late.length, 1);
        assertEq(late[0], alice);
        assertEq(staking.eligibleGuardians(5, 10).length, 0);
    }

    // --- invariant: every bonded token is accounted for ----------------------------------------

    function testFuzz_Accounting(uint96 stakeAmt, uint96 unbondAmt, uint8 reports) public {
        stakeAmt = uint96(bound(stakeAmt, MIN, 9_000 ether));
        unbondAmt = uint96(bound(unbondAmt, 1, stakeAmt));
        reports = uint8(bound(reports, 0, 5));

        _register(alice, stakeAmt);
        _guard(alice, carol);
        if (stakeAmt - unbondAmt >= MIN) {
            vm.prank(alice);
            staking.requestUnbond(unbondAmt);
        }
        for (uint256 i; i < reports; i++) {
            vm.warp(block.timestamp + WINDOW + 1);
            vm.prank(dave);
            staking.reportMissedHeartbeat(alice);
        }

        GuardianStaking.Guardian memory g = staking.getGuardian(alice);
        assertEq(token.balanceOf(address(staking)), uint256(g.stake) + g.unbonding);
        assertEq(token.balanceOf(address(staking)) + token.balanceOf(dave) + token.balanceOf(BURN), stakeAmt);
    }
}
