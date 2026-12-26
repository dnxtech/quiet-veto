/** The video, in order. `voice` is spoken and becomes the subtitle; `caption` is printed on the frame. */
export const STAND_IN = "TESTNET · Stand-in token, not launched through Flap";
export const FORK = "LOCAL FORK · A simulation, not a live launch";

export const story = [
  {
    id: "title",
    caption: "",
    voice: "A token team is about to spend the treasury. Say no in public, and you get mocked, or banned. So most holders say nothing. Quiet Veto lets them object without showing it.",
  },
  {
    id: "launch",
    caption: "The launch, simulated on a local copy of testnet",
    voice: "It is built for Flap Pool Launch: the token's trading tax goes into a vault, and the team has to ask before taking any of it out. This part is a simulation on a local copy of testnet. The token launches, tax reaches the vault, and the team can ask for money.",
  },
  {
    id: "request",
    caption: "The team asks for half the treasury",
    voice: "From here on, everything is live on BSC testnet, with a stand-in token. The team wants half the treasury. Asking does not move it. It opens a voting window.",
  },
  {
    id: "object",
    caption: "Holder 1 locks tokens and objects",
    voice: "The first holder locks tokens and objects. The choice is encrypted in the browser with Zama's fully homomorphic encryption before it is sent.",
  },
  {
    id: "approve",
    caption: "Holder 2 locks tokens and does not object",
    voice: "The second holder does not object. Both send the same kind of transaction, and both earn the same reward.",
  },
  {
    id: "ballots",
    caption: "The two ballots as the chain sees them",
    voice: "On chain, the two ballots look alike. Who took part, and how much they locked, are public. What they chose is not.",
  },
  {
    id: "close",
    caption: "Voting window (10 minutes, demo setting) skipped",
    voice: "The demo window is ten minutes, cut here. Anyone can close the vote. The tally stays encrypted: the contract compares it with the threshold without ever revealing it.",
  },
  {
    id: "blocked",
    caption: "Only the verdict is decrypted",
    voice: "Only one answer is decrypted. Blocked. The proof is checked on chain, and the money stays where it is.",
  },
  {
    id: "allowed",
    caption: "A second request, and nobody objects",
    voice: "A second request, and this time nobody objects. The verdict is allowed, and the vault pays. Holders take back their tokens and claim their reward.",
  },
  {
    id: "secrets",
    caption: "What is encrypted, and who can decrypt it",
    voice: "Nobody can decrypt a ballot, or the running tally. Anyone can decrypt the verdict, once voting has closed. There is no admin key, and no way to sweep the vault.",
  },
  {
    id: "limits",
    caption: "What is not private",
    voice: "Not everything is hidden. People can see that you took part and how much you locked. If only you could have caused a block, the verdict points at you. And you can prove your own vote to someone else.",
  },
  {
    id: "end",
    caption: "",
    voice: "Next: the Flap launch on testnet, an adapter for Four meme, and an audit. Quiet Veto. Sealed vetoes for launch treasuries.",
  },
] as const;

export type SegmentId = (typeof story)[number]["id"];

export const LAUNCHED = "TESTNET · Token launched through Flap";

/** Lines that change once the token really is a Flap launch. Not yet filmed: there has been no launch. */
const launched: Partial<Record<SegmentId, { caption?: string; voice: string }>> = {
  launch: {
    caption: "Launched through Flap on BSC testnet",
    voice: "It is built for Flap Pool Launch: the token's trading tax goes into a vault, and the team has to ask before taking any of it out. This token was launched that way on BSC testnet. Its treasury comes from real trading tax.",
  },
  request: {
    voice: "The team wants half the treasury. Asking does not move it. It opens a voting window.",
  },
  end: {
    voice: "Next: an adapter for Four meme, an audit, and mainnet. Quiet Veto. Sealed vetoes for launch treasuries.",
  },
};

export const storyFor = (standIn: boolean) =>
  story.map((segment) => (standIn ? segment : { ...segment, ...launched[segment.id] }));
