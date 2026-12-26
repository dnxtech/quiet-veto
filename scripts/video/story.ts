/**
 * The video, in order. `lines` are spoken one by one and become the subtitles; the animation is timed to them.
 * `chapter` is the label on screen. `caption` is printed on the raw frames record.ts films.
 */
export const STAND_IN = "TESTNET · Stand-in token, not launched through Flap";
export const FORK = "LOCAL FORK · A simulation, not a live launch";

export const story = [
  {
    id: "title",
    chapter: "The problem",
    caption: "",
    lines: [
      "Picture this.",
      "Your token's team says they're taking half the treasury.",
      "For marketing.",
      "You don't love that.",
      "But say so in public, and suddenly you're the FUD guy. Maybe you get banned.",
      "So you say nothing. And so does everyone else.",
      "Quiet Veto lets you say no, without anyone seeing you say it.",
    ],
  },
  {
    id: "launch",
    chapter: "The vault",
    caption: "The launch, simulated on a local copy of testnet",
    lines: [
      "It's built for Flap Pool Launch.",
      "The token's trading tax drops into a vault, and the team has to ask before touching it.",
      "To be straight with you: this part is a simulation, on a local copy of testnet.",
      "The token launches, tax lands in the vault, and the team asks for money.",
    ],
  },
  {
    id: "request",
    chapter: "The ask",
    caption: "The team asks for half the treasury",
    lines: [
      "From here on, it's real: live on BSC testnet, with a stand-in token.",
      "The team asks for half the treasury.",
      "Asking doesn't move a single coin.",
      "It just starts the clock.",
    ],
  },
  {
    id: "object",
    chapter: "Ballot one",
    caption: "Holder 1 locks tokens and objects",
    lines: [
      "Our first holder isn't having it.",
      "They lock some tokens, and hit Object.",
      "Before that choice even leaves the browser, it's encrypted with Zama's fully homomorphic encryption.",
    ],
  },
  {
    id: "approve",
    chapter: "Ballot two",
    caption: "Holder 2 locks tokens and does not object",
    lines: [
      "Holder number two is fine with it, and picks No objection.",
      "Same kind of click, same kind of transaction, same reward.",
    ],
  },
  {
    id: "ballots",
    chapter: "What the chain sees",
    caption: "The two ballots as the chain sees them",
    lines: [
      "Here's all the blockchain gets to see: two ballots that look alike.",
      "Who voted, and how much they locked? Public.",
      "What they actually said? Sealed.",
    ],
  },
  {
    id: "close",
    chapter: "Counting blind",
    caption: "Voting window (10 minutes, demo setting) skipped",
    lines: [
      "Ten minutes later (we cut the waiting), someone closes the vote.",
      "And here's the neat part.",
      "The contract checks the encrypted count against the threshold, without ever opening it.",
    ],
  },
  {
    id: "blocked",
    chapter: "The verdict",
    caption: "Only the verdict is decrypted",
    lines: [
      "Only one thing gets unlocked: yes, or no.",
      "And the answer is... blocked.",
      "The proof is checked on chain, and the money stays right where it is.",
    ],
  },
  {
    id: "allowed",
    chapter: "Round two",
    caption: "A second request, and nobody objects",
    lines: [
      "Round two. This time, nobody objects.",
      "Allowed.",
      "The vault pays out, and holders get their tokens back, plus a little something for showing up.",
    ],
  },
  {
    id: "secrets",
    chapter: "Who sees what",
    caption: "What is encrypted, and who can decrypt it",
    lines: [
      "So, who can see what?",
      "Your choice? Nobody. The running count? Nobody.",
      "The final verdict? Anyone, once voting closes.",
      "And there's no admin key, and no way to sweep the vault.",
    ],
  },
  {
    id: "limits",
    chapter: "What's not hidden",
    caption: "What is not private",
    lines: [
      "Not everything is hidden, and we'd rather tell you.",
      "People can see that you took part, and how much you locked.",
      "If you're the only one big enough to block, a block points straight at you.",
      "And you can still prove your vote to someone else, so a briber could ask you to.",
    ],
  },
  {
    id: "end",
    chapter: "What's next",
    caption: "",
    lines: [
      "Next up: a real Flap launch on testnet, an adapter for Four.meme, and an audit.",
      "Quiet Veto.",
      "Say no, quietly.",
    ],
  },
] as const;

export type SegmentId = (typeof story)[number]["id"];
export type Segment = { id: SegmentId; chapter: string; caption: string; lines: readonly string[] };

/** How the voice should read words it would otherwise stumble on. Subtitles keep the written form. */
export const SPOKEN: [RegExp, string][] = [
  [/Four\.meme/g, "Four meem"],
  [/FUD/g, "fud"],
  [/BSC/g, "B S C"],
];

export const LAUNCHED = "TESTNET · Token launched through Flap";

/** Lines that change once the token really is a Flap launch. Not yet filmed: there has been no launch. */
const launched: Partial<Record<SegmentId, { caption?: string; lines: string[] }>> = {
  launch: {
    caption: "Launched through Flap on BSC testnet",
    lines: [
      "It's built for Flap Pool Launch.",
      "The token's trading tax drops into a vault, and the team has to ask before touching it.",
      "This token was launched exactly that way, on BSC testnet.",
      "Its treasury comes from real trading tax.",
    ],
  },
  request: {
    lines: [
      "Here's a live one.",
      "The team asks for half the treasury.",
      "Asking doesn't move a single coin.",
      "It just starts the clock.",
    ],
  },
  end: {
    lines: ["Next up: an adapter for Four.meme, an audit, and mainnet.", "Quiet Veto.", "Say no, quietly."],
  },
};

export const storyFor = (standIn: boolean): Segment[] =>
  story.map((segment) => (standIn ? segment : { ...segment, ...launched[segment.id] }));
