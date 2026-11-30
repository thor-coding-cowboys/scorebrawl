import { TRPCClientError } from "@trpc/client";
import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../../src/db/index";
import * as matchRepository from "../../src/repositories/match-repository";
import { gameSession, playerAchievement } from "../../src/db/schema/league-schema";
import { createAuthContext } from "../setup/auth-context-util";
import { createPlayers } from "../setup/season-context-util";
import { createTRPCTestClient } from "./trpc-test-client";

async function getAchievementTypes(playerId: string): Promise<string[]> {
	const db = getDb(env.DB);
	const rows = await db
		.select({ type: playerAchievement.type })
		.from(playerAchievement)
		.where(eq(playerAchievement.playerId, playerId));
	return rows.map((r) => r.type);
}

describe("season router", () => {
	let sessionToken: string;

	beforeEach(async () => {
		const ctx = await createAuthContext();
		sessionToken = ctx.sessionToken;
	});

	it("lists all seasons for league", async () => {
		const client = createTRPCTestClient({ sessionToken });

		const result = await client.season.getAll.query();

		expect(result).toBeInstanceOf(Array);
	});

	it("creates a season with players", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		// Create players first
		await createPlayers(ctx, 3);

		const result = await client.season.create.mutate({
			name: "Test Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		expect(result).toBeDefined();
		expect(result.name).toBe("Test Season");
		expect(result.slug).toBeDefined();
	});

	it("fails to create season without enough players", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		// Don't create any players

		await expect(
			client.season.create.mutate({
				name: "Test Season",
				initialScore: 1000,
				scoreType: "elo",
				kFactor: 32,
				startDate: new Date(),
			})
		).rejects.toThrow(TRPCClientError);
	});

	it("gets season by slug", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		// Create players and season
		await createPlayers(ctx, 2);
		const season = await client.season.create.mutate({
			name: "Test Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		const result = await client.season.getBySlug.query({
			seasonSlug: season.slug,
		});

		expect(result.id).toBe(season.id);
		expect(result.name).toBe("Test Season");
	});

	it("updates season closed status", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		// Create players and season
		await createPlayers(ctx, 2);
		const season = await client.season.create.mutate({
			name: "Test Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		const result = await client.season.updateClosedStatus.mutate({
			seasonSlug: season.slug,
			closed: true,
		});

		expect(result.closed).toBe(true);
	});

	it("ends active sessions when season is closed", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		await createPlayers(ctx, 2);
		const season = await client.season.create.mutate({
			name: "Session Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});
		const seasonPlayers = await client.seasonPlayer.getAll.query({ seasonSlug: season.slug });
		const session = await client.session.create.mutate({
			seasonSlug: season.slug,
			rotationMode: "winner-stays",
			teamSize: 1,
			maxConsecutiveGames: null,
			seasonPlayerIds: seasonPlayers.map((p) => p.id),
		});

		await client.season.updateClosedStatus.mutate({ seasonSlug: season.slug, closed: true });

		const [row] = await getDb(env.DB)
			.select({ status: gameSession.status, endedAt: gameSession.endedAt })
			.from(gameSession)
			.where(eq(gameSession.id, session.id));
		expect(row.status).toBe("ended");
		expect(row.endedAt).toBeInstanceOf(Date);
	});

	it("checks slug availability within league scope", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		// Create players first
		await createPlayers(ctx, 3);

		// Create a season with a specific slug
		await client.season.create.mutate({
			name: "Test Season",
			slug: "test-season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		// Check that the slug is now taken within this league
		const slugTaken = await client.season.checkSlugAvailability.query({
			slug: "test-season",
		});
		expect(slugTaken.available).toBe(false);

		// Check that a different slug is available
		const differentSlug = await client.season.checkSlugAvailability.query({
			slug: "different-season",
		});
		expect(differentSlug.available).toBe(true);
	});

	it("returns unauthorized without session", async () => {
		const client = createTRPCTestClient();

		await expect(client.season.getAll.query()).rejects.toThrow(TRPCClientError);
	});
});

describe("season router — season_winner", () => {
	let ctx: Awaited<ReturnType<typeof createAuthContext>>;
	let client: ReturnType<typeof createTRPCTestClient>;

	beforeEach(async () => {
		ctx = await createAuthContext();
		client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
	});

	it("grants season_winner to the top-scoring player when season is closed", async () => {
		await createPlayers(ctx, 2);
		const season = await client.season.create.mutate({
			name: "Winner Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		const standings = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });
		const winner = standings[0];
		const loser = standings[1];

		// Winner gains elo, loser loses it
		await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 3,
			awayScore: 0,
			homeTeamPlayerIds: [winner.id],
			awayTeamPlayerIds: [loser.id],
		});

		await client.season.updateClosedStatus.mutate({ seasonSlug: season.slug, closed: true });

		const winnerTypes = await getAchievementTypes(winner.playerId);
		const loserTypes = await getAchievementTypes(loser.playerId);
		expect(winnerTypes).toContain("season_winner");
		expect(loserTypes).not.toContain("season_winner");
	});

	it("is idempotent when closing an already-closed season", async () => {
		await createPlayers(ctx, 2);
		const season = await client.season.create.mutate({
			name: "Winner Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		const standings = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });
		await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 2,
			awayScore: 0,
			homeTeamPlayerIds: [standings[0].id],
			awayTeamPlayerIds: [standings[1].id],
		});

		await client.season.updateClosedStatus.mutate({ seasonSlug: season.slug, closed: true });
		await client.season.updateClosedStatus.mutate({ seasonSlug: season.slug, closed: true });

		const types = await getAchievementTypes(standings[0].playerId);
		expect(types.filter((t) => t === "season_winner")).toHaveLength(1);
	});

	it("does not revoke season_winner when season is reopened", async () => {
		await createPlayers(ctx, 2);
		const season = await client.season.create.mutate({
			name: "Winner Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		const standings = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });
		await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 2,
			awayScore: 0,
			homeTeamPlayerIds: [standings[0].id],
			awayTeamPlayerIds: [standings[1].id],
		});

		await client.season.updateClosedStatus.mutate({ seasonSlug: season.slug, closed: true });
		const closedTypes = await getAchievementTypes(standings[0].playerId);
		expect(closedTypes).toContain("season_winner");

		// Reopening must not revoke the already-earned achievement
		await client.season.updateClosedStatus.mutate({ seasonSlug: season.slug, closed: false });
		const reopenedTypes = await getAchievementTypes(standings[0].playerId);
		expect(reopenedTypes).toContain("season_winner");
	});

	it("does not duplicate season_winner when closing, reopening and closing again", async () => {
		await createPlayers(ctx, 2);
		const season = await client.season.create.mutate({
			name: "Winner Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		const standings = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });
		await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 2,
			awayScore: 0,
			homeTeamPlayerIds: [standings[0].id],
			awayTeamPlayerIds: [standings[1].id],
		});

		await client.season.updateClosedStatus.mutate({ seasonSlug: season.slug, closed: true });
		await client.season.updateClosedStatus.mutate({ seasonSlug: season.slug, closed: false });
		await client.season.updateClosedStatus.mutate({ seasonSlug: season.slug, closed: true });

		const types = await getAchievementTypes(standings[0].playerId);
		expect(types.filter((t) => t === "season_winner")).toHaveLength(1);
	});
});

describe("season router — getSummary", () => {
	let ctx: Awaited<ReturnType<typeof createAuthContext>>;
	let client: ReturnType<typeof createTRPCTestClient>;

	beforeEach(async () => {
		ctx = await createAuthContext();
		client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
	});

	const createEloSeason = () =>
		client.season.create.mutate({
			name: "Summary Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

	it("returns empty champions and highlights for a season without matches", async () => {
		await createPlayers(ctx, 2);
		const season = await createEloSeason();

		const summary = await client.season.getSummary.query({ seasonSlug: season.slug });

		expect(summary.matchCount).toBe(0);
		expect(summary.playerCount).toBe(2);
		expect(summary.champions).toHaveLength(0);
		expect(summary.podium).toHaveLength(2);
		expect(summary.teamPodium).toHaveLength(0);
		expect(summary.championStats).toBeNull();
		expect(summary.highlights).toEqual({
			longestWinStreak: null,
			biggestUpset: null,
			biggestGain: null,
			mostMatches: null,
			biggestWin: null,
			mostWins: null,
			bestWinRate: null,
		});
	});

	it("returns podium, champion and highlights", async () => {
		await createPlayers(ctx, 3);
		const season = await createEloSeason();
		const [a, b, c] = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });

		const play = (home: string, away: string) =>
			matchRepository.create({
				db: getDb(env.DB),
				input: {
					seasonId: season.id,
					homeScore: 2,
					awayScore: 0,
					homeTeamPlayerIds: [home],
					awayTeamPlayerIds: [away],
					userId: ctx.user.id,
				},
			});
		await play(a.id, b.id);
		await play(a.id, c.id);
		await play(a.id, b.id);
		await play(c.id, a.id);

		await client.season.updateClosedStatus.mutate({ seasonSlug: season.slug, closed: true });
		const summary = await client.season.getSummary.query({ seasonSlug: season.slug });
		const standings = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });

		expect(summary.matchCount).toBe(4);
		expect(summary.podium.map((p) => p.id)).toEqual(standings.slice(0, 3).map((p) => p.id));
		expect(summary.champions.map((p) => p.id)).toEqual([standings[0].id]);

		const champion = summary.podium[0];
		expect(champion.id).toBe(a.id);
		expect(champion.matchCount).toBe(4);
		expect(champion.winRate).toBe(75);

		expect(summary.highlights.longestWinStreak).toEqual({
			player: expect.objectContaining({ id: a.id }),
			length: 3,
		});
		expect(summary.highlights.mostMatches).toEqual({
			player: expect.objectContaining({ id: a.id }),
			matchCount: 4,
		});
		expect(summary.highlights.biggestUpset?.winners.map((p) => p.id)).toEqual([c.id]);
		expect(summary.highlights.biggestUpset?.losers.map((p) => p.id)).toEqual([a.id]);
		expect(summary.highlights.biggestUpset?.winnerOdds).toBeLessThan(0.5);
		expect(summary.highlights.biggestGain?.player.id).toBe(c.id);
		expect(summary.highlights.biggestWin).toMatchObject({ winnerScore: 2, loserScore: 0 });
		expect(summary.highlights.mostWins).toEqual({
			player: expect.objectContaining({ id: a.id }),
			winCount: 3,
		});
		expect(summary.highlights.bestWinRate).toBeNull();

		expect(summary.championStats).toMatchObject({
			longestStreak: 3,
			pointsGained: champion.score - 1000,
			biggestWin: { winnerScore: 2, loserScore: 0 },
		});
		expect(summary.championStats?.peakScore).toBeGreaterThanOrEqual(champion.score);
		expect(summary.championStats?.biggestWin?.opponents).toHaveLength(1);
	});

	it("returns team podium when team standings exist", async () => {
		await createPlayers(ctx, 4);
		const season = await createEloSeason();
		const [a, b, c, d] = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });

		await matchRepository.create({
			db: getDb(env.DB),
			input: {
				seasonId: season.id,
				homeScore: 2,
				awayScore: 1,
				homeTeamPlayerIds: [a.id, b.id],
				awayTeamPlayerIds: [c.id, d.id],
				userId: ctx.user.id,
			},
		});

		const summary = await client.season.getSummary.query({ seasonSlug: season.slug });

		expect(summary.teamPodium).toHaveLength(2);
		expect(summary.teamPodium[0].winRate).toBe(100);
		expect(summary.teamPodium[1].winRate).toBe(0);
	});
});

describe("season router — getSummary win rate", () => {
	it("picks the best win rate among players with at least five matches", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
		await createPlayers(ctx, 2);
		const season = await client.season.create.mutate({
			name: "Win Rate Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});
		const [a, b] = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });

		for (const [home, away] of [
			[a.id, b.id],
			[a.id, b.id],
			[a.id, b.id],
			[a.id, b.id],
			[b.id, a.id],
		]) {
			await matchRepository.create({
				db: getDb(env.DB),
				input: {
					seasonId: season.id,
					homeScore: 3,
					awayScore: 1,
					homeTeamPlayerIds: [home],
					awayTeamPlayerIds: [away],
					userId: ctx.user.id,
				},
			});
		}

		const summary = await client.season.getSummary.query({ seasonSlug: season.slug });

		expect(summary.highlights.bestWinRate).toEqual({
			player: expect.objectContaining({ id: a.id }),
			winRate: 80,
			matchCount: 5,
		});
	});
});

describe("season router — access control", () => {
	it("rejects a season slug from another league", async () => {
		const owner = await createAuthContext();
		const ownerClient = createTRPCTestClient({ sessionToken: owner.sessionToken });
		await createPlayers(owner, 2);
		const season = await ownerClient.season.create.mutate({
			name: "Private Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		const outsider = await createAuthContext();
		const outsiderClient = createTRPCTestClient({ sessionToken: outsider.sessionToken });

		await expect(
			outsiderClient.season.getBySlug.query({ seasonSlug: season.slug })
		).rejects.toThrow(/Season not found/i);
		await expect(
			outsiderClient.season.getCountInfo.query({ seasonSlug: season.slug })
		).rejects.toThrow(/Season not found/i);

		expect(
			(await ownerClient.season.getBySlug.query({ seasonSlug: season.slug })).id
		).toBeDefined();
	});
});

describe("season router — edit", () => {
	let ctx: Awaited<ReturnType<typeof createAuthContext>>;
	let client: ReturnType<typeof createTRPCTestClient>;

	beforeEach(async () => {
		ctx = await createAuthContext();
		client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
		await createPlayers(ctx, 3);
	});

	const createEloSeason = () =>
		client.season.create.mutate({
			name: "Edit Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

	it("changes an elo season to 3-1-0 and generates fixtures before any match", async () => {
		const season = await createEloSeason();

		await client.season.edit.mutate({ seasonSlug: season.slug, scoreType: "3-1-0", rounds: 2 });

		const updated = await client.season.getBySlug.query({ seasonSlug: season.slug });
		expect(updated).toMatchObject({ scoreType: "3-1-0", rounds: 2, initialScore: 0, kFactor: -1 });
		const fixtures = await client.season.getFixtures.query({ seasonSlug: season.slug });
		expect(fixtures).toHaveLength(6);
		const standings = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });
		expect(standings.every((s) => s.score === 0)).toBe(true);
	});

	it("changes a 3-1-0 season to elo and removes its fixtures", async () => {
		const season = await client.season.create.mutate({
			name: "Points Season",
			initialScore: 0,
			scoreType: "3-1-0",
			kFactor: -1,
			rounds: 1,
			startDate: new Date(),
		});
		expect(await client.season.getFixtures.query({ seasonSlug: season.slug })).toHaveLength(3);

		await client.season.edit.mutate({
			seasonSlug: season.slug,
			scoreType: "elo",
			initialScore: 1200,
			kFactor: 24,
		});

		const updated = await client.season.getBySlug.query({ seasonSlug: season.slug });
		expect(updated).toMatchObject({
			scoreType: "elo",
			rounds: null,
			initialScore: 1200,
			kFactor: 24,
		});
		expect(await client.season.getFixtures.query({ seasonSlug: season.slug })).toHaveLength(0);
		const standings = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });
		expect(standings.every((s) => s.score === 1200)).toBe(true);
	});

	it("requires elo settings when changing a 3-1-0 season to elo", async () => {
		const season = await client.season.create.mutate({
			name: "Points Season",
			initialScore: 0,
			scoreType: "3-1-0",
			kFactor: -1,
			rounds: 1,
			startDate: new Date(),
		});

		await expect(
			client.season.edit.mutate({ seasonSlug: season.slug, scoreType: "elo" })
		).rejects.toThrow("Initial score and K-factor are required");
	});

	it("allows name and date changes but rejects scoring changes after a match", async () => {
		const season = await createEloSeason();
		const [home, away] = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });
		await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 1,
			awayScore: 0,
			homeTeamPlayerIds: [home.id],
			awayTeamPlayerIds: [away.id],
		});

		const renamed = await client.season.edit.mutate({
			seasonSlug: season.slug,
			name: "Renamed",
			startDate: new Date(),
		});
		expect(renamed.name).toBe("Renamed");

		await expect(
			client.season.edit.mutate({ seasonSlug: season.slug, scoreType: "3-1-0", rounds: 1 })
		).rejects.toThrow("Can only update name, slug, and dates");
	});
});
