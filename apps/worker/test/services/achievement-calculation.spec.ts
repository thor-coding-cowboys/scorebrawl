import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/db/index";
import { playerAchievement } from "../../src/db/schema/league-schema";
import * as matchRepository from "../../src/repositories/match-repository";
import {
	buildAchievementUnlockEvents,
	calculateAchievements,
} from "../../src/services/achievement-calculation";
import { createAuthContext } from "../setup/auth-context-util";
import { createPlayers } from "../setup/season-context-util";
import { createTRPCTestClient } from "../trpc/trpc-test-client";

async function setupLeagueWithSeason() {
	const ctx = await createAuthContext();
	const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
	await createPlayers(ctx, 2);

	const season = await client.season.create.mutate({
		name: "Achievement Test Season",
		initialScore: 1000,
		scoreType: "elo",
		kFactor: 32,
		startDate: new Date(),
	});

	const seasonPlayers = await client.seasonPlayer.getAll.query({
		seasonSlug: season.slug,
	});
	const home = seasonPlayers.find((player) => player.userId === ctx.user.id)!;
	const away = seasonPlayers.find((player) => player.userId !== ctx.user.id)!;

	return { ctx, season, home, away };
}

/** Writes the match only: the achievement service reads rows and has no interest in broadcasts. */
async function createMatch(
	ctx: Awaited<ReturnType<typeof createAuthContext>>,
	seasonId: string,
	homeSeasonPlayerId: string,
	awaySeasonPlayerId: string,
	homeScore: number,
	awayScore: number
) {
	return matchRepository.create({
		db: getDb(env.DB),
		input: {
			seasonId,
			homeScore,
			awayScore,
			homeTeamPlayerIds: [homeSeasonPlayerId],
			awayTeamPlayerIds: [awaySeasonPlayerId],
			userId: ctx.user.id,
		},
	});
}

async function achievementsOf(playerId: string) {
	const db = getDb(env.DB);
	return db.select().from(playerAchievement).where(eq(playerAchievement.playerId, playerId));
}

describe("calculateAchievements", () => {
	it("no season players", async () => {
		const db = getDb(env.DB);

		expect(await calculateAchievements(db, [])).toEqual([]);
	});

	it("a player who has just earned a five win streak", async () => {
		const { ctx, season, home, away } = await setupLeagueWithSeason();
		for (let game = 0; game < 5; game++) {
			await createMatch(ctx, season.id, home.id, away.id, 2, 1);
		}

		const result = await calculateAchievements(getDb(env.DB), [home.id]);

		expect(result).toEqual([
			{ playerId: home.playerId, name: home.name, image: null, type: "5_win_streak" },
		]);
		expect(await achievementsOf(home.playerId)).toEqual([
			{
				id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
				playerId: home.playerId,
				type: "5_win_streak",
				createdAt: expect.any(Date),
				updatedAt: expect.any(Date),
				deletedAt: null,
			},
		]);
	});

	it("a second call after the achievements were stored", async () => {
		const { ctx, season, home, away } = await setupLeagueWithSeason();
		for (let game = 0; game < 5; game++) {
			await createMatch(ctx, season.id, home.id, away.id, 2, 1);
		}
		const db = getDb(env.DB);
		await calculateAchievements(db, [home.id]);

		const result = await calculateAchievements(db, [home.id]);

		expect(result).toEqual([]);
		expect(await achievementsOf(home.playerId)).toHaveLength(1);
	});

	it("two players on opposite sides of the same games", async () => {
		const { ctx, season, home, away } = await setupLeagueWithSeason();
		for (let game = 0; game < 5; game++) {
			await createMatch(ctx, season.id, home.id, away.id, 2, 1);
		}

		const result = await calculateAchievements(getDb(env.DB), [home.id, away.id]);

		expect(result).toEqual([
			{ playerId: home.playerId, name: home.name, image: null, type: "5_win_streak" },
		]);
		expect(await achievementsOf(away.playerId)).toEqual([]);
	});

	it("an away player who wins five clean sheets", async () => {
		const { ctx, season, home, away } = await setupLeagueWithSeason();
		for (let game = 0; game < 5; game++) {
			await createMatch(ctx, season.id, home.id, away.id, 0, 2);
		}

		const result = await calculateAchievements(getDb(env.DB), [away.id]);

		expect(result).toEqual([
			{ playerId: away.playerId, name: away.name, image: null, type: "5_win_streak" },
			{
				playerId: away.playerId,
				name: away.name,
				image: null,
				type: "5_clean_sheet_streak",
			},
		]);
	});
});

describe("buildAchievementUnlockEvents", () => {
	it("maps a new achievement to an unlock event", () => {
		const events = buildAchievementUnlockEvents([
			{ playerId: "p1", name: "Alice", image: null, type: "5_win_streak" },
		]);

		expect(events).toEqual([
			{
				type: "achievement:unlock",
				data: {
					player: { id: "p1", name: "Alice", image: null },
					type: "5_win_streak",
				},
			},
		]);
	});

	it("no new achievements", () => {
		expect(buildAchievementUnlockEvents([])).toEqual([]);
	});
});
