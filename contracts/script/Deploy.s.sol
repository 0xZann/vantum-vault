// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {TestVNTM} from "../src/TestVNTM.sol";
import {GuardianStaking} from "../src/GuardianStaking.sol";

/// Deploys the testnet prototype: TestVNTM plus GuardianStaking.
/// forge script script/Deploy.s.sol --rpc-url https://rpc.testnet.chain.robinhood.com --broadcast --interactives 1
contract Deploy is Script {
    function run() external {
        vm.startBroadcast();
        address deployer = msg.sender;
        TestVNTM token = new TestVNTM();
        GuardianStaking staking = new GuardianStaking(
            token,
            1_000 ether, // min stake
            3 days, // unbonding period (short for testnet)
            1 days, // heartbeat window
            1_000, // 10% protocol fee
            deployer, // treasury
            deployer // owner and slasher
        );
        vm.stopBroadcast();
        console.log("TestVNTM", address(token));
        console.log("GuardianStaking", address(staking));
    }
}
