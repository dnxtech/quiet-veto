import { parseAbi } from "viem";

export const vaultAbi = parseAbi([
  "struct Proposal { address recipient; uint64 votingEnds; uint64 resolvedAt; uint64 threshold; uint64 totalWeight; uint32 ballots; bool closed; uint8 outcome; uint256 amount; uint256 reward; bytes32 tally; bytes32 blocked; string reason; }",
  "struct Ballot { uint256 amount; bool unlocked; bool rewardClaimed; }",
  "function creator() view returns (address)",
  "function params() view returns (uint16 thresholdBps, uint16 rewardBps, uint32 votingPeriod)",
  "function treasury() view returns (uint256)",
  "function rewardPool() view returns (uint256)",
  "function proposalCount() view returns (uint256)",
  "function state(uint256) view returns (uint8)",
  "function nextQueueAt() view returns (uint256)",
  "function proposal(uint256) view returns (Proposal)",
  "function ballotOf(uint256,address) view returns (Ballot)",
  "function votersOf(uint256) view returns (address[])",
  "function sync()",
  "function queueWithdrawal(address,uint256,string) returns (uint256)",
  "function castBallot(uint256,uint256,bytes32,bytes)",
  "function close(uint256)",
  "function finalize(uint256,bool,bytes)",
  "function unlock(uint256)",
  "function claimReward(uint256)",
]);
