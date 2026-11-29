import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type SessionPlayerState,
	computeWinnerStaysLineup,
	type WinnerStaysRotationInput,
} from "../../src/services/session/strategies/winner-stays";

function makePlayer(id: string, overrides: Partial<SessionPlayerState> = {}): SessionPlayerState {
	return {
		id,
		seasonPlayerId: `sp-${id}`,
		status: "playing",
		queuePosition: 0,
		consecutiveGames: 1,
		...overrides,
	};
}

function waiter(id: string, queuePosition: number, consecutiveGames = 0): SessionPlayerState {
	return makePlayer(id, {
		status: "waiting",
		queuePosition,
		consecutiveGames,
	});
}

function base(overrides: Partial<WinnerStaysRotationInput> = {}): WinnerStaysRotationInput {
	return {
		settings: {
			mode: "winner-stays",
			maxConsecutiveGames: null,
			winnersTakePriority: false,
			randomizerType: "off",
			autoCoinToss: false,
			alwaysSplitConstraints: [],
		},
		teamSize: 1,
		players: [],
		lastMatchResult: "home",
		lastMatchHome: [],
		lastMatchAway: [],
		matchHistory: [],
		resolvedCoinTossWinnerIds: null,
		...overrides,
	};
}

function allPlayerIds(result: { homePlayerIds: string[]; awayPlayerIds: string[] }): string[] {
	return [...result.homePlayerIds, ...result.awayPlayerIds];
}

function withRandomizer(
	randomizerType: WinnerStaysRotationInput["settings"]["randomizerType"]
): WinnerStaysRotationInput["settings"] {
	return {
		mode: "winner-stays",
		maxConsecutiveGames: null,
		winnersTakePriority: false,
		randomizerType,
		autoCoinToss: false,
		alwaysSplitConstraints: [],
	};
}

/** Deterministic `Math.random` so a sampled result does not change between runs. */
function seededRandom(seed: number) {
	let state = seed;
	return () => {
		state = (state * 1664525 + 1013904223) % 4294967296;
		return state / 4294967296;
	};
}

afterEach(() => vi.restoreAllMocks());

function sameTeamRate(
	results: Array<{ homePlayerIds: string[]; awayPlayerIds: string[] }>,
	a: string,
	b: string
): number {
	const together = results.filter(
		(result) =>
			(result.homePlayerIds.includes(a) && result.homePlayerIds.includes(b)) ||
			(result.awayPlayerIds.includes(a) && result.awayPlayerIds.includes(b))
	);
	return together.length / results.length;
}

describe("No waiters → nobody rotates", () => {
	it("1v1 no waiters → rotatedOut empty", () => {
		const h1 = makePlayer("h1", { queuePosition: 0 });
		const a1 = makePlayer("a1", { queuePosition: 1 });
		const result = computeWinnerStaysLineup(
			base({ teamSize: 1, players: [h1, a1], lastMatchHome: ["h1"], lastMatchAway: ["a1"] })
		);
		expect(result.rotatedOut).toHaveLength(0);
		expect(result.coinTossNeeded).toBeNull();
	});

	it("2v2 no waiters → rotatedOut empty", () => {
		const players = [
			makePlayer("h1", { queuePosition: 0 }),
			makePlayer("h2", { queuePosition: 1 }),
			makePlayer("a1", { queuePosition: 2 }),
			makePlayer("a2", { queuePosition: 3 }),
		];
		const result = computeWinnerStaysLineup(
			base({ teamSize: 2, players, lastMatchHome: ["h1", "h2"], lastMatchAway: ["a1", "a2"] })
		);
		expect(result.rotatedOut).toHaveLength(0);
	});
});

describe("Winner-stays: select by queuePosition ASC", () => {
	it("player with highest queuePosition is rotated out regardless of consecutiveGames", () => {
		const h1 = makePlayer("h1", { queuePosition: 3, consecutiveGames: 1 });
		const a1 = makePlayer("a1", { queuePosition: 1, consecutiveGames: 1 });
		const w1 = waiter("w1", 0, 0);
		const w2 = waiter("w2", 2, 0);
		const result = computeWinnerStaysLineup(
			base({ teamSize: 1, players: [h1, a1, w1, w2], lastMatchHome: ["h1"], lastMatchAway: ["a1"] })
		);
		expect(result.rotatedOut).toEqual(["h1"]);
	});

	it("player with lowest queuePosition is selected even with high consecutiveGames", () => {
		const h1 = makePlayer("h1", { queuePosition: 0, consecutiveGames: 5 });
		const a1 = makePlayer("a1", { queuePosition: 1, consecutiveGames: 1 });
		const w1 = waiter("w1", 2, 0);
		const result = computeWinnerStaysLineup(
			base({ teamSize: 1, players: [h1, a1, w1], lastMatchHome: ["h1"], lastMatchAway: ["a1"] })
		);
		expect(result.rotatedOut).toHaveLength(0);
		expect(allPlayerIds(result)).toContain("h1");
	});

	it("winnersTakePriority setting does NOT affect selection order", () => {
		const h1 = makePlayer("h1", { queuePosition: 3, consecutiveGames: 1 });
		const a1 = makePlayer("a1", { queuePosition: 1, consecutiveGames: 1 });
		const w1 = waiter("w1", 0, 0);
		const w2 = waiter("w2", 2, 0);
		const result = computeWinnerStaysLineup(
			base({
				teamSize: 1,
				settings: {
					mode: "winner-stays",
					maxConsecutiveGames: null,
					winnersTakePriority: true,
					randomizerType: "off",
					autoCoinToss: false,
					alwaysSplitConstraints: [],
				},
				players: [h1, a1, w1, w2],
				lastMatchHome: ["h1"],
				lastMatchAway: ["a1"],
			})
		);
		expect(result.rotatedOut).toEqual(["h1"]);
	});
});

describe("randomizerType", () => {
	it("all selected players are assigned to teams", () => {
		const h1 = makePlayer("h1", { queuePosition: 0 });
		const a1 = makePlayer("a1", { queuePosition: 1 });
		const w1 = waiter("w1", 2);
		const w2 = waiter("w2", 3);
		const result = computeWinnerStaysLineup(
			base({
				teamSize: 2,
				settings: {
					mode: "winner-stays",
					maxConsecutiveGames: null,
					winnersTakePriority: false,
					randomizerType: "fisher-yates",
					autoCoinToss: false,
					alwaysSplitConstraints: [],
				},
				players: [h1, a1, w1, w2],
				lastMatchHome: ["h1"],
				lastMatchAway: ["a1"],
			})
		);
		expect(allPlayerIds(result)).toHaveLength(4);
		expect(result.homePlayerIds).toHaveLength(2);
		expect(result.awayPlayerIds).toHaveLength(2);
	});

	it("randomizerType off with no waiters keeps teams stable (winners stay)", () => {
		const h1 = makePlayer("h1", { queuePosition: 0 });
		const h2 = makePlayer("h2", { queuePosition: 1 });
		const a1 = makePlayer("a1", { queuePosition: 2 });
		const a2 = makePlayer("a2", { queuePosition: 3 });
		const result = computeWinnerStaysLineup(
			base({
				teamSize: 2,
				players: [h1, h2, a1, a2],
				lastMatchResult: "home",
				lastMatchHome: ["h1", "h2"],
				lastMatchAway: ["a1", "a2"],
			})
		);
		expect(result.homePlayerIds).toEqual(["h1", "h2"]);
		expect(result.awayPlayerIds).toEqual(["a1", "a2"]);
	});
});

describe("randomizerType: fisher-yates", () => {
	it("assigns the same players to different teams across games", () => {
		vi.spyOn(Math, "random").mockImplementation(seededRandom(1));

		const players = [
			makePlayer("h1", { queuePosition: 0 }),
			makePlayer("h2", { queuePosition: 1 }),
			makePlayer("a1", { queuePosition: 2 }),
			makePlayer("a2", { queuePosition: 3 }),
		];

		const homeTeams = new Set<string>();
		for (let game = 0; game < 20; game++) {
			const result = computeWinnerStaysLineup(
				base({
					teamSize: 2,
					settings: withRandomizer("fisher-yates"),
					players,
					lastMatchHome: ["h1", "h2"],
					lastMatchAway: ["a1", "a2"],
				})
			);
			homeTeams.add([...result.homePlayerIds].sort().join(","));
		}

		expect(homeTeams.size).toBeGreaterThan(1);
	});
});

describe("randomizerType: diversity", () => {
	const history = Array.from({ length: 10 }, () => ({
		homePlayerIds: ["h1", "h2"],
		awayPlayerIds: ["a1", "a2"],
	}));

	it("splits players who teamed up in earlier games", () => {
		vi.spyOn(Math, "random").mockImplementation(seededRandom(2));

		const players = [
			makePlayer("h1", { queuePosition: 0 }),
			makePlayer("h2", { queuePosition: 1 }),
			makePlayer("a1", { queuePosition: 2 }),
			makePlayer("a2", { queuePosition: 3 }),
		];

		const results = Array.from({ length: 60 }, () =>
			computeWinnerStaysLineup(
				base({
					teamSize: 2,
					settings: withRandomizer("diversity"),
					players,
					lastMatchHome: ["h1", "h2"],
					lastMatchAway: ["a1", "a2"],
					matchHistory: history,
				})
			)
		);

		expect(sameTeamRate(results, "h1", "h2")).toBeLessThan(0.1);
	});

	it("splits players who teamed up in earlier games while others wait", () => {
		vi.spyOn(Math, "random").mockImplementation(seededRandom(3));

		const players = [
			makePlayer("h1", { queuePosition: 0 }),
			makePlayer("h2", { queuePosition: 1 }),
			waiter("w1", 2),
			waiter("w2", 3),
			waiter("w3", 4),
			waiter("w4", 5),
			makePlayer("a1", { queuePosition: 6 }),
			makePlayer("a2", { queuePosition: 7 }),
		];

		const results = Array.from({ length: 60 }, () =>
			computeWinnerStaysLineup(
				base({
					teamSize: 2,
					settings: withRandomizer("diversity"),
					players,
					lastMatchHome: ["h1", "h2"],
					lastMatchAway: ["a1", "a2"],
					matchHistory: history,
				})
			)
		);

		expect(sameTeamRate(results, "h1", "h2")).toBeLessThan(0.1);
	});
});

describe("Always-split constraints", () => {
	it("constrained players end up on opposite teams", () => {
		const h1 = makePlayer("h1", { queuePosition: 0 });
		const h2 = makePlayer("h2", { queuePosition: 1 });
		const a1 = makePlayer("a1", { queuePosition: 2 });
		const a2 = makePlayer("a2", { queuePosition: 3 });
		const result = computeWinnerStaysLineup(
			base({
				teamSize: 2,
				settings: {
					mode: "winner-stays",
					maxConsecutiveGames: null,
					winnersTakePriority: false,
					randomizerType: "off",
					autoCoinToss: false,
					alwaysSplitConstraints: [["sp-h1", "sp-h2"]],
				},
				players: [h1, h2, a1, a2],
				lastMatchHome: ["h1", "h2"],
				lastMatchAway: ["a1", "a2"],
			})
		);
		const h1Home = result.homePlayerIds.includes("h1");
		const h2Home = result.homePlayerIds.includes("h2");
		expect(h1Home).not.toBe(h2Home);
	});
});

describe("Out players", () => {
	it("out players are excluded from selection", () => {
		const h1 = makePlayer("h1", { queuePosition: 0 });
		const a1 = makePlayer("a1", { queuePosition: 1 });
		const out1 = makePlayer("out1", { status: "out", queuePosition: 2 });
		const w1 = waiter("w1", 3);
		const result = computeWinnerStaysLineup(
			base({
				teamSize: 1,
				players: [h1, a1, out1, w1],
				lastMatchHome: ["h1"],
				lastMatchAway: ["a1"],
			})
		);
		expect(allPlayerIds(result)).not.toContain("out1");
	});
});

describe("Draw handling", () => {
	it("draw with equal consecutive sums triggers coin toss", () => {
		const h1 = makePlayer("h1", { queuePosition: 0, consecutiveGames: 1 });
		const h2 = makePlayer("h2", { queuePosition: 1, consecutiveGames: 1 });
		const a1 = makePlayer("a1", { queuePosition: 2, consecutiveGames: 1 });
		const a2 = makePlayer("a2", { queuePosition: 3, consecutiveGames: 1 });
		const result = computeWinnerStaysLineup(
			base({
				teamSize: 2,
				players: [h1, h2, a1, a2],
				lastMatchResult: "draw",
				lastMatchHome: ["h1", "h2"],
				lastMatchAway: ["a1", "a2"],
			})
		);
		expect(result.coinTossNeeded?.conflictType).toBe("draw-tiebreak");
	});
});
