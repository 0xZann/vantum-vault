// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title GuardianStaking (prototype, ownerless)
/// @notice Stake to Guard for Vantum. Guardians lock $VNTM as a bond, publish an
///         ML-KEM public key that vault owners encrypt their recovery share to,
///         prove they are online with heartbeats, and are paid per vault they
///         guard.
///
///         There is no owner. Every setting is fixed at deployment, nobody can
///         move or freeze a guardian's stake, and the only penalty is an
///         automatic one: a guardian who guards at least one vault and misses
///         its heartbeat window can be reported by anyone. Part of the penalty
///         rewards the reporter and the rest is burned.
///
/// @dev    PROTOTYPE, UNAUDITED, TESTNET ONLY. Guardian choice happens off-chain.
contract GuardianStaking is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status {
        None,
        Active,
        Unbonding
    }

    struct Guardian {
        uint128 stake; // bonded, counts toward eligibility
        uint128 unbonding; // leaving, still penalizable until withdrawn
        uint64 unlockAt; // when `unbonding` can be withdrawn
        uint64 lastHeartbeat; // last proof of being online
        uint64 lastPenalty; // last time a missed heartbeat was penalized
        uint32 assigned; // vaults currently guarded
        Status status;
        bytes32 kemKeyHash; // keccak256 of the ML-KEM public key (full key is in events)
    }

    uint16 public constant BPS = 10_000;
    uint16 public constant MAX_PROTOCOL_FEE_BPS = 2_000; // 20%
    uint16 public constant MAX_PENALTY_BPS = 2_000; // 20% per missed window
    uint64 public constant MAX_UNBONDING_PERIOD = 60 days;
    uint64 public constant MIN_HEARTBEAT_WINDOW = 1 hours;
    address public constant BURN = 0x000000000000000000000000000000000000dEaD;

    IERC20 public immutable token;
    uint256 public immutable minStake;
    uint64 public immutable unbondingPeriod;
    uint64 public immutable heartbeatWindow;
    uint16 public immutable protocolFeeBps;
    uint16 public immutable penaltyBps;
    uint16 public immutable reporterRewardBps; // share of a penalty paid to the reporter
    address public immutable treasury; // receives the protocol share of vault fees

    mapping(address guardian => Guardian) private _guardians;
    mapping(address vaultOwner => address guardian) public guardianOf;

    address[] private _guardianList;
    mapping(address guardian => bool) private _listed;

    event GuardianRegistered(address indexed guardian, uint256 amount, bytes kemPublicKey);
    event StakeAdded(address indexed guardian, uint256 amount, uint256 newStake);
    event KemKeyRotated(address indexed guardian, bytes kemPublicKey);
    event Heartbeat(address indexed guardian, uint256 timestamp);
    event UnbondRequested(address indexed guardian, uint256 amount, uint256 unlockAt);
    event Withdrawn(address indexed guardian, uint256 amount);
    event GuardianAssigned(address indexed vaultOwner, address indexed guardian);
    event GuardianReleased(address indexed vaultOwner, address indexed guardian);
    event GuardianResigned(address indexed vaultOwner, address indexed guardian);
    event FeePaid(address indexed vaultOwner, address indexed guardian, uint256 toGuardian, uint256 toTreasury);
    event MissedHeartbeatPenalized(address indexed guardian, address indexed reporter, uint256 amount, uint256 reward);

    error AlreadyRegistered();
    error NotActive();
    error BelowMinStake();
    error EmptyKey();
    error ZeroAmount();
    error InsufficientStake();
    error StillAssigned(uint32 assigned);
    error NothingToWithdraw();
    error StillLocked(uint256 unlockAt);
    error NotEligible(address guardian);
    error AlreadyHasGuardian(address guardian);
    error NoGuardian();
    error CannotGuardSelf();
    error NotYourVault();
    error NotPenalizable(address guardian);
    error InvalidParam();
    error ZeroAddress();

    constructor(
        IERC20 token_,
        uint256 minStake_,
        uint64 unbondingPeriod_,
        uint64 heartbeatWindow_,
        uint16 protocolFeeBps_,
        uint16 penaltyBps_,
        uint16 reporterRewardBps_,
        address treasury_
    ) {
        if (address(token_) == address(0) || treasury_ == address(0)) revert ZeroAddress();
        if (minStake_ == 0) revert InvalidParam();
        if (unbondingPeriod_ > MAX_UNBONDING_PERIOD) revert InvalidParam();
        if (heartbeatWindow_ < MIN_HEARTBEAT_WINDOW) revert InvalidParam();
        if (protocolFeeBps_ > MAX_PROTOCOL_FEE_BPS) revert InvalidParam();
        if (penaltyBps_ == 0 || penaltyBps_ > MAX_PENALTY_BPS) revert InvalidParam();
        if (reporterRewardBps_ > BPS) revert InvalidParam();

        token = token_;
        minStake = minStake_;
        unbondingPeriod = unbondingPeriod_;
        heartbeatWindow = heartbeatWindow_;
        protocolFeeBps = protocolFeeBps_;
        penaltyBps = penaltyBps_;
        reporterRewardBps = reporterRewardBps_;
        treasury = treasury_;
    }

    // ---------------------------------------------------------------------
    // Guardians
    // ---------------------------------------------------------------------

    /// @notice Become a guardian by bonding at least `minStake` tokens.
    /// @param kemPublicKey ML-KEM public key vault owners encrypt shares to.
    function register(uint256 amount, bytes calldata kemPublicKey) external nonReentrant {
        Guardian storage g = _guardians[msg.sender];
        if (g.status != Status.None) revert AlreadyRegistered();
        if (amount < minStake) revert BelowMinStake();
        if (kemPublicKey.length == 0) revert EmptyKey();

        token.safeTransferFrom(msg.sender, address(this), amount);

        g.stake = uint128(amount);
        g.status = Status.Active;
        g.lastHeartbeat = uint64(block.timestamp);
        g.lastPenalty = 0;
        g.kemKeyHash = keccak256(kemPublicKey);

        if (!_listed[msg.sender]) {
            _listed[msg.sender] = true;
            _guardianList.push(msg.sender);
        }
        emit GuardianRegistered(msg.sender, amount, kemPublicKey);
    }

    function addStake(uint256 amount) external nonReentrant {
        Guardian storage g = _guardians[msg.sender];
        if (g.status != Status.Active) revert NotActive();
        if (amount == 0) revert ZeroAmount();
        token.safeTransferFrom(msg.sender, address(this), amount);
        g.stake += uint128(amount);
        emit StakeAdded(msg.sender, amount, g.stake);
    }

    function rotateKemKey(bytes calldata kemPublicKey) external {
        Guardian storage g = _guardians[msg.sender];
        if (g.status != Status.Active) revert NotActive();
        if (kemPublicKey.length == 0) revert EmptyKey();
        g.kemKeyHash = keccak256(kemPublicKey);
        emit KemKeyRotated(msg.sender, kemPublicKey);
    }

    /// @notice Proof of being online. Call at least once per `heartbeatWindow`
    ///         to stay eligible and avoid the missed-heartbeat penalty.
    function heartbeat() external {
        Guardian storage g = _guardians[msg.sender];
        if (g.status != Status.Active) revert NotActive();
        g.lastHeartbeat = uint64(block.timestamp);
        emit Heartbeat(msg.sender, block.timestamp);
    }

    /// @notice Start leaving with `amount`. A partial unbond must leave at
    ///         least `minStake`; a full unbond needs zero guarded vaults.
    ///         Each request restarts the timer for the whole unbonding balance.
    ///         No approval from anyone is needed.
    function requestUnbond(uint256 amount) external {
        Guardian storage g = _guardians[msg.sender];
        if (g.status != Status.Active) revert NotActive();
        if (amount == 0) revert ZeroAmount();
        if (amount > g.stake) revert InsufficientStake();

        uint256 remaining = g.stake - amount;
        if (remaining == 0) {
            if (g.assigned != 0) revert StillAssigned(g.assigned);
            g.status = Status.Unbonding;
        } else if (remaining < minStake) {
            revert BelowMinStake();
        }

        g.stake = uint128(remaining);
        g.unbonding += uint128(amount);
        g.unlockAt = uint64(block.timestamp) + unbondingPeriod;
        emit UnbondRequested(msg.sender, amount, g.unlockAt);
    }

    function withdraw() external nonReentrant {
        Guardian storage g = _guardians[msg.sender];
        uint256 amount = g.unbonding;
        if (amount == 0) revert NothingToWithdraw();
        if (block.timestamp < g.unlockAt) revert StillLocked(g.unlockAt);

        g.unbonding = 0;
        g.unlockAt = 0;
        if (g.status == Status.Unbonding && g.stake == 0) {
            g.status = Status.None;
            g.kemKeyHash = bytes32(0);
            g.lastHeartbeat = 0;
            g.lastPenalty = 0;
        }
        token.safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
    }

    /// @notice A guardian stops guarding one vault. The vault owner must
    ///         pick a new guardian and move the share off-chain.
    function resign(address vaultOwner) external {
        if (guardianOf[vaultOwner] != msg.sender) revert NotYourVault();
        delete guardianOf[vaultOwner];
        _guardians[msg.sender].assigned -= 1;
        emit GuardianResigned(vaultOwner, msg.sender);
    }

    // ---------------------------------------------------------------------
    // Vault owners
    // ---------------------------------------------------------------------

    function assignGuardian(address guardian) external {
        if (guardian == msg.sender) revert CannotGuardSelf();
        address current = guardianOf[msg.sender];
        if (current != address(0)) revert AlreadyHasGuardian(current);
        if (!isEligible(guardian)) revert NotEligible(guardian);

        guardianOf[msg.sender] = guardian;
        _guardians[guardian].assigned += 1;
        emit GuardianAssigned(msg.sender, guardian);
    }

    function releaseGuardian() external {
        address guardian = guardianOf[msg.sender];
        if (guardian == address(0)) revert NoGuardian();
        delete guardianOf[msg.sender];
        _guardians[guardian].assigned -= 1;
        emit GuardianReleased(msg.sender, guardian);
    }

    /// @notice Pay your guardian for its work. A `protocolFeeBps` share goes
    ///         to the treasury; the rest goes straight to the guardian.
    function payFee(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        address guardian = guardianOf[msg.sender];
        if (guardian == address(0)) revert NoGuardian();

        uint256 toTreasury = (amount * protocolFeeBps) / BPS;
        uint256 toGuardian = amount - toTreasury;
        if (toTreasury != 0) token.safeTransferFrom(msg.sender, treasury, toTreasury);
        token.safeTransferFrom(msg.sender, guardian, toGuardian);
        emit FeePaid(msg.sender, guardian, toGuardian, toTreasury);
    }

    // ---------------------------------------------------------------------
    // Automatic penalty
    // ---------------------------------------------------------------------

    /// @notice Anyone can report a guardian that guards at least one vault and
    ///         has been silent for longer than `heartbeatWindow`. It loses
    ///         `penaltyBps` of everything it has bonded; the reporter gets
    ///         `reporterRewardBps` of that and the rest is burned. The same
    ///         guardian can be reported again only after another full window.
    function reportMissedHeartbeat(address guardian) external nonReentrant {
        if (!isPenalizable(guardian)) revert NotPenalizable(guardian);
        Guardian storage g = _guardians[guardian];

        uint256 total = uint256(g.stake) + g.unbonding;
        uint256 amount = (total * penaltyBps) / BPS;
        if (amount == 0) revert ZeroAmount();

        uint256 fromStake = amount <= g.stake ? amount : g.stake;
        g.stake -= uint128(fromStake);
        g.unbonding -= uint128(amount - fromStake);
        g.lastPenalty = uint64(block.timestamp);

        uint256 reward = (amount * reporterRewardBps) / BPS;
        if (reward != 0) token.safeTransfer(msg.sender, reward);
        if (amount - reward != 0) token.safeTransfer(BURN, amount - reward);
        emit MissedHeartbeatPenalized(guardian, msg.sender, amount, reward);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function isEligible(address guardian) public view returns (bool) {
        Guardian storage g = _guardians[guardian];
        return g.status == Status.Active && g.stake >= minStake
            && block.timestamp <= uint256(g.lastHeartbeat) + heartbeatWindow;
    }

    function isPenalizable(address guardian) public view returns (bool) {
        Guardian storage g = _guardians[guardian];
        if (g.assigned == 0) return false;
        if (uint256(g.stake) + g.unbonding == 0) return false;
        uint256 since = g.lastHeartbeat > g.lastPenalty ? g.lastHeartbeat : g.lastPenalty;
        return block.timestamp > since + heartbeatWindow;
    }

    function getGuardian(address guardian) external view returns (Guardian memory) {
        return _guardians[guardian];
    }

    function guardianCount() external view returns (uint256) {
        return _guardianList.length;
    }

    function guardianAt(uint256 index) external view returns (address) {
        return _guardianList[index];
    }

    /// @notice Eligible guardians in [start, start + limit) of the list, for
    ///         the off-chain picker. Pages keep gas bounded as the list grows.
    function eligibleGuardians(uint256 start, uint256 limit) external view returns (address[] memory) {
        return _filter(start, limit, true);
    }

    /// @notice Guardians in [start, start + limit) that can be reported now.
    function penalizableGuardians(uint256 start, uint256 limit) external view returns (address[] memory) {
        return _filter(start, limit, false);
    }

    function _filter(uint256 start, uint256 limit, bool eligible) internal view returns (address[] memory out) {
        uint256 end = start + limit;
        if (end > _guardianList.length) end = _guardianList.length;
        if (start >= end) return new address[](0);
        address[] memory tmp = new address[](end - start);
        uint256 n;
        for (uint256 i = start; i < end; i++) {
            address a = _guardianList[i];
            if (eligible ? isEligible(a) : isPenalizable(a)) tmp[n++] = a;
        }
        out = new address[](n);
        for (uint256 i; i < n; i++) {
            out[i] = tmp[i];
        }
    }
}
