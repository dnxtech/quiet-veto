// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import {FHE, ebool, euint64, externalEbool} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {IDirectLaunchVault} from "src/flap/ILaunchVaultSpec.sol";
import {VaultUISchema, VaultMethodSchema, FieldDescriptor} from "src/flap/IVaultSchemas.sol";

/// @notice A tax vault whose team withdrawals holders can block with sealed ballots.
/// @dev No owner, no upgrade, no sweep. Deployed as an immutable EIP-1167 clone.
///      Only the final boolean of a proposal is ever made decryptable.
contract QuietVetoVault is IDirectLaunchVault, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    /// @dev Ballot weights are token wei divided by this, so they fit euint64.
    uint256 public constant WEIGHT_UNIT = 1e12;
    uint256 public constant FINALIZE_WINDOW = 7 days;

    enum State {
        None,
        Voting,
        AwaitingClose,
        AwaitingProof,
        Passed,
        Blocked,
        Expired
    }

    enum Outcome {
        Open,
        Passed,
        Blocked
    }

    struct Params {
        uint16 thresholdBps;
        uint16 rewardBps;
        uint32 votingPeriod;
    }

    struct Proposal {
        address recipient;
        uint64 votingEnds;
        uint64 resolvedAt;
        uint64 threshold;
        uint64 totalWeight;
        uint32 ballots;
        bool closed;
        Outcome outcome;
        uint256 amount;
        uint256 reward;
        euint64 tally;
        ebool blocked;
        string reason;
    }

    struct Ballot {
        uint256 amount;
        bool unlocked;
        bool rewardClaimed;
    }

    address public token;
    address public creator;
    Params public params;
    uint256 public treasury;
    uint256 public rewardPool;
    uint256 public rewardsOwed;
    uint256 public proposalCount;
    bool private _initialized;
    mapping(uint256 => Proposal) internal _proposals;
    mapping(uint256 => mapping(address => Ballot)) internal _ballots;
    mapping(uint256 => address[]) internal _voters;

    event Revenue(uint256 toTreasury, uint256 toRewards);
    event Queued(uint256 indexed id, address recipient, uint256 amount, string reason, uint256 votingEnds);
    event BallotCast(uint256 indexed id, address indexed voter, uint256 amount);
    event Closed(uint256 indexed id, bytes32 resultHandle);
    event Finalized(uint256 indexed id, bool blocked);
    event Unlocked(uint256 indexed id, address indexed voter, uint256 amount);
    event RewardClaimed(uint256 indexed id, address indexed voter, uint256 amount);

    error AlreadyInitialized();
    error BadParams();
    error ZeroAddress();
    error OnlyCreator();
    error ProposalOpen();
    error CoolingDown(uint256 until);
    error BadAmount();
    error SupplyTooSmall();
    error NotVoting();
    error AlreadyVoted();
    error DustBallot();
    error NotAwaitingClose();
    error NotAwaitingProof();
    error PaymentFailed();
    error StillVoting();
    error NothingToUnlock();
    error NothingToClaim();

    constructor() {
        _initialized = true;
    }

    function initialize(address token_, address creator_, Params calldata params_) external {
        if (_initialized) revert AlreadyInitialized();
        _initialized = true;
        if (token_ == address(0) || creator_ == address(0)) revert ZeroAddress();
        if (
            params_.thresholdBps < 50 || params_.thresholdBps > 2000 || params_.rewardBps < 100
                || params_.rewardBps > 5000 || params_.votingPeriod < 10 minutes || params_.votingPeriod > 14 days
        ) revert BadParams();
        FHE.setCoprocessor(ZamaConfig.getBscCoprocessorConfig());
        token = token_;
        creator = creator_;
        params = params_;
    }

    /// @dev Empty on purpose: the tax dispatch must never fail here. `sync` does the accounting.
    receive() external payable {}

    function sync() public {
        uint256 fresh = address(this).balance - (treasury + rewardPool + rewardsOwed);
        if (fresh == 0) return;
        uint256 toRewards = (fresh * params.rewardBps) / 10_000;
        rewardPool += toRewards;
        treasury += fresh - toRewards;
        emit Revenue(fresh - toRewards, toRewards);
    }

    // --- queue ---

    function queueWithdrawal(address recipient, uint256 amount, string calldata reason)
        external
        returns (uint256 id)
    {
        if (msg.sender != creator) revert OnlyCreator();
        sync();
        if (proposalCount != 0) _retire(proposalCount);
        if (recipient == address(0)) revert ZeroAddress();
        if (amount == 0 || amount > treasury) revert BadAmount();
        uint256 threshold = (IERC20(token).totalSupply() * params.thresholdBps) / 10_000 / WEIGHT_UNIT;
        if (threshold == 0) revert SupplyTooSmall();

        id = ++proposalCount;
        Proposal storage p = _proposals[id];
        p.recipient = recipient;
        p.amount = amount;
        p.reason = reason;
        p.votingEnds = uint64(block.timestamp + params.votingPeriod);
        p.threshold = SafeCast.toUint64(threshold);
        p.reward = rewardPool;
        rewardsOwed += rewardPool;
        rewardPool = 0;
        p.tally = FHE.asEuint64(0);
        FHE.allowThis(p.tally);
        emit Queued(id, recipient, amount, reason, p.votingEnds);
    }

    /// @dev The previous proposal must be over and cooled down; an unclaimed pot with no voters rolls over.
    function _retire(uint256 id) private {
        State s = state(id);
        if (s != State.Passed && s != State.Blocked && s != State.Expired) revert ProposalOpen();
        uint256 until = nextQueueAt();
        if (block.timestamp < until) revert CoolingDown(until);
        Proposal storage p = _proposals[id];
        if (p.ballots == 0 && p.reward != 0) {
            rewardsOwed -= p.reward;
            rewardPool += p.reward;
            p.reward = 0;
        }
    }

    // --- ballots ---

    /// @notice Lock tokens and cast a sealed ballot. Both choices look identical on-chain.
    function castBallot(uint256 id, uint256 amount, externalEbool object, bytes calldata inputProof)
        external
        nonReentrant
    {
        if (state(id) != State.Voting) revert NotVoting();
        Ballot storage b = _ballots[id][msg.sender];
        if (b.amount != 0) revert AlreadyVoted();

        uint256 balanceBefore = IERC20(token).balanceOf(address(this));
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = IERC20(token).balanceOf(address(this)) - balanceBefore;
        uint64 weight = SafeCast.toUint64(received / WEIGHT_UNIT);
        if (weight == 0) revert DustBallot();
        b.amount = received;

        Proposal storage p = _proposals[id];
        ebool choice = FHE.fromExternal(object, inputProof);
        p.tally = FHE.add(p.tally, FHE.select(choice, FHE.asEuint64(weight), FHE.asEuint64(0)));
        FHE.allowThis(p.tally);
        p.totalWeight += weight;
        p.ballots += 1;
        _voters[id].push(msg.sender);
        emit BallotCast(id, msg.sender, received);
    }

    function unlock(uint256 id) external nonReentrant {
        Ballot storage b = _ballots[id][msg.sender];
        if (b.amount == 0 || b.unlocked) revert NothingToUnlock();
        if (block.timestamp < _proposals[id].votingEnds) revert StillVoting();
        b.unlocked = true;
        IERC20(token).safeTransfer(msg.sender, b.amount);
        emit Unlocked(id, msg.sender, b.amount);
    }

    function claimReward(uint256 id) external nonReentrant {
        Ballot storage b = _ballots[id][msg.sender];
        if (b.amount == 0 || b.rewardClaimed) revert NothingToClaim();
        Proposal storage p = _proposals[id];
        if (block.timestamp < p.votingEnds) revert StillVoting();
        uint256 share = (p.reward * (b.amount / WEIGHT_UNIT)) / p.totalWeight;
        if (share == 0) revert NothingToClaim();
        b.rewardClaimed = true;
        rewardsOwed -= share;
        (bool ok,) = msg.sender.call{value: share}("");
        if (!ok) revert PaymentFailed();
        emit RewardClaimed(id, msg.sender, share);
    }

    // --- resolution ---

    /// @notice Compare the sealed tally with the threshold and publish only that boolean.
    function close(uint256 id) external {
        if (state(id) != State.AwaitingClose) revert NotAwaitingClose();
        Proposal storage p = _proposals[id];
        p.closed = true;
        p.blocked = FHE.ge(p.tally, p.threshold);
        FHE.allowThis(p.blocked);
        FHE.makePubliclyDecryptable(p.blocked);
        emit Closed(id, ebool.unwrap(p.blocked));
    }

    /// @notice Anyone may deliver Zama's proof. Without one, nothing ever moves.
    function finalize(uint256 id, bool blocked, bytes calldata decryptionProof) external nonReentrant {
        if (state(id) != State.AwaitingProof) revert NotAwaitingProof();
        sync();
        Proposal storage p = _proposals[id];
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = ebool.unwrap(p.blocked);
        FHE.checkSignatures(handles, abi.encode(blocked), decryptionProof);

        p.resolvedAt = uint64(block.timestamp);
        p.outcome = blocked ? Outcome.Blocked : Outcome.Passed;
        emit Finalized(id, blocked);
        if (!blocked) {
            treasury -= p.amount;
            (bool ok,) = p.recipient.call{value: p.amount}("");
            if (!ok) revert PaymentFailed();
        }
    }

    // --- views ---

    function state(uint256 id) public view returns (State) {
        if (id == 0 || id > proposalCount) return State.None;
        Proposal storage p = _proposals[id];
        if (p.outcome == Outcome.Passed) return State.Passed;
        if (p.outcome == Outcome.Blocked) return State.Blocked;
        if (block.timestamp < p.votingEnds) return State.Voting;
        if (block.timestamp >= p.votingEnds + FINALIZE_WINDOW) return State.Expired;
        return p.closed ? State.AwaitingProof : State.AwaitingClose;
    }

    function nextQueueAt() public view returns (uint256) {
        if (proposalCount == 0) return 0;
        Proposal storage p = _proposals[proposalCount];
        uint256 over = p.outcome == Outcome.Open ? p.votingEnds + FINALIZE_WINDOW : p.resolvedAt;
        return over + params.votingPeriod;
    }

    function proposal(uint256 id) external view returns (Proposal memory) {
        return _proposals[id];
    }

    function ballotOf(uint256 id, address voter) external view returns (Ballot memory) {
        return _ballots[id][voter];
    }

    function votersOf(uint256 id) external view returns (address[] memory) {
        return _voters[id];
    }

    function confidentialProtocolId() external view returns (uint256) {
        return ZamaConfig.getConfidentialProtocolId();
    }

    function description() external view returns (string memory) {
        // Two concatenations keep the compiler inside its stack limit.
        string memory rules = string.concat(
            "Quiet Veto vault. Sealed ballots can block a team withdrawal. Blocked when ",
            Strings.toString(params.thresholdBps),
            " bps of supply objects. Voting lasts ",
            Strings.toString(params.votingPeriod)
        );
        return string.concat(
            rules,
            "s. Tax split: ",
            Strings.toString(10_000 - params.rewardBps),
            " bps to the treasury of creator ",
            Strings.toHexString(creator),
            " (vetoable), ",
            Strings.toString(params.rewardBps),
            " bps to voters. No owner, no upgrades."
        );
    }

    function vaultUISchema() external pure returns (VaultUISchema memory schema) {
        schema.vaultType = "QuietVetoVault";
        schema.description = "Holders block team withdrawals with sealed ballots. Cast ballots in the Quiet Veto app.";
        schema.methods = new VaultMethodSchema[](5);
        schema.methods[0] = _viewMethod("treasury", "BNB the team may request");
        schema.methods[1] = _viewMethod("rewardPool", "BNB waiting for the next ballot");
        schema.methods[2] = _idMethod("close", "Seal the verdict after voting ends");
        schema.methods[3] = _idMethod("unlock", "Take back your locked tokens");
        schema.methods[4] = _idMethod("claimReward", "Claim your ballot reward");
    }

    function _viewMethod(string memory name, string memory text) private pure returns (VaultMethodSchema memory m) {
        m.name = name;
        m.description = text;
        m.outputs = new FieldDescriptor[](1);
        m.outputs[0] = FieldDescriptor("amount", "uint256", text, 18);
    }

    function _idMethod(string memory name, string memory text) private pure returns (VaultMethodSchema memory m) {
        m.name = name;
        m.description = text;
        m.inputs = new FieldDescriptor[](1);
        m.inputs[0] = FieldDescriptor("id", "uint256", "Proposal id", 0);
        m.isWriteMethod = true;
    }
}
