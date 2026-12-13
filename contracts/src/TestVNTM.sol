// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title TestVNTM
/// @notice Testnet stand-in for $VNTM. It has no value and exists only so the
///         Stake to Guard prototype can be tried before the real token launches.
///         Anyone can claim a fixed amount from the faucet once per day.
contract TestVNTM is ERC20 {
    uint256 public constant FAUCET_AMOUNT = 10_000 ether;
    uint256 public constant FAUCET_COOLDOWN = 1 days;

    mapping(address account => uint256 timestamp) public lastClaim;

    error FaucetCooldown(uint256 availableAt);

    constructor() ERC20("Vantum Test Token", "tVNTM") {}

    /// @notice Mints FAUCET_AMOUNT test tokens to the caller, once per day.
    function faucet() external {
        uint256 last = lastClaim[msg.sender];
        if (last != 0 && block.timestamp < last + FAUCET_COOLDOWN) {
            revert FaucetCooldown(last + FAUCET_COOLDOWN);
        }
        lastClaim[msg.sender] = block.timestamp;
        _mint(msg.sender, FAUCET_AMOUNT);
    }
}
