// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {TestVNTM} from "../src/TestVNTM.sol";
import {GuardianStaking} from "../src/GuardianStaking.sol";

contract GuardianStakingTest is Test {
    TestVNTM token;
    GuardianStaking staking;

    address owner = makeAddr("owner");
    address treasury = makeAddr("treasury");
    address alice = makeAddr("alice"); // guardian
    address bob = makeAddr("bob"); // guardian
    address carol = makeAddr("carol"); // vault owner

    uint256 constant MIN = 1_000 ether;
    uint64 constant UNBOND = 7 days;
    uint64 constant WINDOW = 1 days;
    uint16 constant FEE_BPS = 1_000; // 10%
    bytes constant KEY = hex"a1b2c3d4";

    function setUp() public {
        token = new TestVNTM();
        staking = new GuardianStaking(token, MIN, UNBOND, WINDOW, FEE_BPS, treasury, owner);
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

    // --- faucet -----------------------------------------------------------

    function test_FaucetCooldown() public {
        vm.prank(alice);
        vm.expectRevert();
        token.faucet();
        vm.warp(block.timestamp + 1 days);
        vm.prank(alice);
        token.faucet();
        assertEq(token.balanceOf(alice), 20_000 ether);
    }

    // --- register ---------------------------------------------------------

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

    function test_RegisterRevertsBelowMin() public {
        vm.prank(alice);
        vm.expectRevert(GuardianStaking.BelowMinStake.selector);
        staking.register(MIN - 1, KEY);
    }

    function test_RegisterRevertsTwice() public {
        _register(alice, MIN);
        vm.prank(alice);
        vm.expectRevert(GuardianStaking.AlreadyRegistered.selector);
        staking.register(MIN, KEY);
    }

    function test_RegisterRevertsEmptyKey() public {
        vm.prank(alice);
        vm.expectRevert(GuardianStaking.EmptyKey.selector);
        staking.register(MIN, "");
    }

    // --- stake, key, heartbeat ---------------------------------------------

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

    // --- assignment ----------------------------------------------------------

    function test_AssignReleaseAndResign() public {
        _register(alice, MIN);
        vm.prank(carol);
        staking.assignGuardian(alice);
        assertEq(staking.guardianOf(carol), alice);
        assertEq(staking.getGuardian(alice).assigned, 1);

        vm.prank(carol);
        staking.releaseGuardian();
        assertEq(staking.guardianOf(carol), address(0));
        assertEq(staking.getGuardian(alice).assigned, 0);

        vm.prank(carol);
        staking.assignGuardian(alice);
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

        vm.prank(carol);
        staking.assignGuardian(alice);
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

    // --- fees ----------------------------------------------------------------

    function test_PayFeeSplits() public {
        _register(alice, MIN);
        vm.prank(carol);
        staking.assignGuardian(alice);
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

    // --- unbond and withdraw ---------------------------------------------------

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

    function test_FullUnbondBlockedWhileGuarding() public {
        _register(alice, MIN);
        vm.prank(carol);
        staking.assignGuardian(alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GuardianStaking.StillAssigned.selector, uint32(1)));
        staking.requestUnbond(MIN);
    }

    function test_FullExitAndReRegister() public {
        _register(alice, MIN);
        vm.prank(alice);
        staking.requestUnbond(MIN);
        assertFalse(staking.isEligible(alice));
        assertEq(uint8(staking.getGuardian(alice).status), uint8(GuardianStaking.Status.Unbonding));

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

    // --- slashing --------------------------------------------------------------

    function test_SlashOnlySlasher() public {
        _register(alice, MIN);
        vm.prank(carol);
        vm.expectRevert(GuardianStaking.NotSlasher.selector);
        staking.slash(alice, 1_000, bytes32("evidence"));
    }

    function test_SlashCoversUnbonding() public {
        _register(alice, 2_000 ether);
        vm.prank(alice);
        staking.requestUnbond(2_000 ether);

        vm.prank(owner);
        staking.slash(alice, 5_000, bytes32("evidence"));
        GuardianStaking.Guardian memory g = staking.getGuardian(alice);
        assertEq(g.unbonding, 1_000 ether);
        assertEq(token.balanceOf(treasury), 1_000 ether);
    }

    function test_SlashTakesStakeFirstAndMakesIneligible() public {
        _register(alice, 1_200 ether);
        vm.prank(alice);
        staking.requestUnbond(200 ether);

        vm.prank(owner);
        staking.slash(alice, 5_000, bytes32("evidence")); // 50% of 1,200 = 600, all from stake
        GuardianStaking.Guardian memory g = staking.getGuardian(alice);
        assertEq(g.stake, 400 ether);
        assertEq(g.unbonding, 200 ether);
        assertFalse(staking.isEligible(alice));
    }

    function test_SlashBpsBounds() public {
        _register(alice, MIN);
        vm.startPrank(owner);
        vm.expectRevert(GuardianStaking.InvalidBps.selector);
        staking.slash(alice, 0, bytes32(0));
        vm.expectRevert(GuardianStaking.InvalidBps.selector);
        staking.slash(alice, 10_001, bytes32(0));
        vm.stopPrank();
    }

    // --- admin -----------------------------------------------------------------

    function test_SetParamsBoundsAndOwner() public {
        vm.prank(carol);
        vm.expectRevert();
        staking.setParams(MIN, UNBOND, WINDOW, FEE_BPS);

        vm.startPrank(owner);
        vm.expectRevert(GuardianStaking.InvalidParam.selector);
        staking.setParams(0, UNBOND, WINDOW, FEE_BPS);
        vm.expectRevert(GuardianStaking.InvalidParam.selector);
        staking.setParams(MIN, 61 days, WINDOW, FEE_BPS);
        vm.expectRevert(GuardianStaking.InvalidParam.selector);
        staking.setParams(MIN, UNBOND, 59 minutes, FEE_BPS);
        vm.expectRevert(GuardianStaking.InvalidParam.selector);
        staking.setParams(MIN, UNBOND, WINDOW, 2_001);
        staking.setParams(2 * MIN, 3 days, 2 days, 500);
        vm.stopPrank();
        assertEq(staking.minStake(), 2 * MIN);
    }

    function test_SetSlasherAndTreasury() public {
        vm.startPrank(owner);
        staking.setSlasher(bob);
        staking.setTreasury(carol);
        vm.stopPrank();
        assertEq(staking.slasher(), bob);
        assertEq(staking.treasury(), carol);
    }

    function test_EligibleGuardiansPage() public {
        _register(alice, MIN);
        _register(bob, MIN);
        vm.warp(block.timestamp + WINDOW + 1);
        vm.prank(bob);
        staking.heartbeat();
        address[] memory list = staking.eligibleGuardians(0, 10);
        assertEq(list.length, 1);
        assertEq(list[0], bob);
        assertEq(staking.eligibleGuardians(5, 10).length, 0);
    }

    // --- invariant: every bonded token is accounted for --------------------------

    function testFuzz_Accounting(uint96 stakeAmt, uint96 unbondAmt, uint16 bps) public {
        stakeAmt = uint96(bound(stakeAmt, MIN, 9_000 ether));
        unbondAmt = uint96(bound(unbondAmt, 1, stakeAmt));
        bps = uint16(bound(bps, 1, 10_000));

        _register(alice, stakeAmt);
        if (stakeAmt - unbondAmt == 0 || stakeAmt - unbondAmt >= MIN) {
            vm.prank(alice);
            staking.requestUnbond(unbondAmt);
        }
        vm.prank(owner);
        try staking.slash(alice, bps, bytes32(0)) {} catch {}

        GuardianStaking.Guardian memory g = staking.getGuardian(alice);
        assertEq(token.balanceOf(address(staking)), uint256(g.stake) + g.unbonding);
        assertEq(token.balanceOf(address(staking)) + token.balanceOf(treasury), stakeAmt);
    }
}
