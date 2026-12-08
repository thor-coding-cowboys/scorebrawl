import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/db/index";
import { match } from "../../src/db/schema/league-schema";
import { createAuthContext } from "../setup/auth-context-util";
import { createPlayers } from "../setup/season-context-util";
import { createTRPCTestClient } from "./trpc-test-client";

describe("match router", () => {
	it("creates a match in season", async () => {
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

		// Get season players
		const seasonPlayers = await client.seasonPlayer.getAll.query({
			seasonSlug: season.slug,
		});

		expect(seasonPlayers.length).toBe(2);

		// Create match
		const match = await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 2,
			awayScore: 1,
			homeTeamPlayerIds: [seasonPlayers[0].id],
			awayTeamPlayerIds: [seasonPlayers[1].id],
		});

		expect(match).toBeDefined();
		expect(match.homeScore).toBe(2);
		expect(match.awayScore).toBe(1);
	});

	it("fails to create match with uneven teams", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		// Create players and season
		await createPlayers(ctx, 4);
		const season = await client.season.create.mutate({
			name: "Test Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		// Get season players
		const seasonPlayers = await client.seasonPlayer.getAll.query({
			seasonSlug: season.slug,
		});

		expect(seasonPlayers.length).toBe(4);

		// Try to create match with uneven teams (3 vs 1)
		await expect(
			client.match.create.mutate({
				seasonSlug: season.slug,
				homeScore: 2,
				awayScore: 1,
				homeTeamPlayerIds: [seasonPlayers[0].id, seasonPlayers[1].id, seasonPlayers[2].id],
				awayTeamPlayerIds: [seasonPlayers[3].id],
			})
		).rejects.toThrow("Teams must have equal number of players");
	});

	it("fails to create match with the same player on both teams", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		await createPlayers(ctx, 4);
		const season = await client.season.create.mutate({
			name: "Test Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		const seasonPlayers = await client.seasonPlayer.getAll.query({
			seasonSlug: season.slug,
		});

		await expect(
			client.match.create.mutate({
				seasonSlug: season.slug,
				homeScore: 2,
				awayScore: 1,
				homeTeamPlayerIds: [seasonPlayers[0].id, seasonPlayers[1].id],
				awayTeamPlayerIds: [seasonPlayers[1].id, seasonPlayers[2].id],
			})
		).rejects.toThrow("A player can only appear once in a match");

		const result = await client.match.getAll.query({ seasonSlug: season.slug });
		expect(result.total).toBe(0);
	});

	it("fails to create match with empty teams", async () => {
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

		// Try to create match with empty home team
		await expect(
			client.match.create.mutate({
				seasonSlug: season.slug,
				homeScore: 2,
				awayScore: 1,
				homeTeamPlayerIds: [],
				awayTeamPlayerIds: ["some-id"],
			})
		).rejects.toThrow("Each team must have at least one player");

		// Try to create match with empty away team
		await expect(
			client.match.create.mutate({
				seasonSlug: season.slug,
				homeScore: 2,
				awayScore: 1,
				homeTeamPlayerIds: ["some-id"],
				awayTeamPlayerIds: [],
			})
		).rejects.toThrow("Each team must have at least one player");
	});

	it("lists matches in season", async () => {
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

		// Get season players and create match
		const seasonPlayers = await client.seasonPlayer.getAll.query({
			seasonSlug: season.slug,
		});

		await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 3,
			awayScore: 2,
			homeTeamPlayerIds: [seasonPlayers[0].id],
			awayTeamPlayerIds: [seasonPlayers[1].id],
		});

		// Get all matches
		const result = await client.match.getAll.query({
			seasonSlug: season.slug,
			limit: 10,
			offset: 0,
		});

		expect(result.matches).toBeInstanceOf(Array);
		expect(result.matches.length).toBe(1);
		expect(result.total).toBe(1);
	});

	it("respects limit parameter when fetching matches", async () => {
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

		// Get season players
		const seasonPlayers = await client.seasonPlayer.getAll.query({
			seasonSlug: season.slug,
		});

		// Create 10 matches
		for (let i = 0; i < 10; i++) {
			await client.match.create.mutate({
				seasonSlug: season.slug,
				homeScore: i,
				awayScore: i + 1,
				homeTeamPlayerIds: [seasonPlayers[0].id],
				awayTeamPlayerIds: [seasonPlayers[1].id],
			});
		}

		// Fetch with limit of 5
		const result = await client.match.getAll.query({
			seasonSlug: season.slug,
			limit: 5,
			offset: 0,
		});

		expect(result.matches).toBeInstanceOf(Array);
		expect(result.matches.length).toBe(5);
		expect(result.total).toBe(10);
	});

	it("removes a match", async () => {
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

		// Get season players and create match
		const seasonPlayers = await client.seasonPlayer.getAll.query({
			seasonSlug: season.slug,
		});

		const match = await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 2,
			awayScore: 0,
			homeTeamPlayerIds: [seasonPlayers[0].id],
			awayTeamPlayerIds: [seasonPlayers[1].id],
		});

		// Remove match
		const result = await client.match.remove.mutate({
			seasonSlug: season.slug,
			matchId: match.id,
		});

		expect(result.success).toBe(true);

		// Verify match is gone
		const matches = await client.match.getAll.query({
			seasonSlug: season.slug,
			limit: 10,
			offset: 0,
		});

		expect(matches.matches.length).toBe(0);
	});

	it("creates teams for 2+ player matches", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		// Create 4 players and season
		await createPlayers(ctx, 4);
		const season = await client.season.create.mutate({
			name: "Test Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		const seasonPlayers = await client.seasonPlayer.getAll.query({
			seasonSlug: season.slug,
		});

		// Create 2v2 match
		await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 2,
			awayScore: 1,
			homeTeamPlayerIds: [seasonPlayers[0].id, seasonPlayers[1].id],
			awayTeamPlayerIds: [seasonPlayers[2].id, seasonPlayers[3].id],
		});

		// Verify teams were created
		const teamStandings = await client.seasonTeam.getStanding.query({
			seasonSlug: season.slug,
		});

		expect(teamStandings.length).toBe(2);
		expect(teamStandings[0].matchCount).toBe(1);
		expect(teamStandings[0].score).not.toBe(1000); // Score should have changed
	});

	it("does not create teams for 1v1 matches", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		// Create 2 players and season
		await createPlayers(ctx, 2);
		const season = await client.season.create.mutate({
			name: "Test Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		const seasonPlayers = await client.seasonPlayer.getAll.query({
			seasonSlug: season.slug,
		});

		// Create 1v1 match
		await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 2,
			awayScore: 1,
			homeTeamPlayerIds: [seasonPlayers[0].id],
			awayTeamPlayerIds: [seasonPlayers[1].id],
		});

		// Verify no teams were created
		const teamStandings = await client.seasonTeam.getStanding.query({
			seasonSlug: season.slug,
		});

		expect(teamStandings.length).toBe(0);
	});

	it("updates team scores correctly", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		// Create 4 players and season
		await createPlayers(ctx, 4);
		const season = await client.season.create.mutate({
			name: "Test Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		const seasonPlayers = await client.seasonPlayer.getAll.query({
			seasonSlug: season.slug,
		});

		// Create 2v2 match where home team wins
		await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 3,
			awayScore: 1,
			homeTeamPlayerIds: [seasonPlayers[0].id, seasonPlayers[1].id],
			awayTeamPlayerIds: [seasonPlayers[2].id, seasonPlayers[3].id],
		});

		// Get team standings
		const teamStandings = await client.seasonTeam.getStanding.query({
			seasonSlug: season.slug,
		});

		expect(teamStandings.length).toBe(2);

		// Find winning and losing teams
		const winningTeam = teamStandings.find((t) => t.winCount === 1);
		const losingTeam = teamStandings.find((t) => t.lossCount === 1);

		expect(winningTeam).toBeDefined();
		expect(losingTeam).toBeDefined();

		if (winningTeam && losingTeam) {
			expect(winningTeam.score).toBeGreaterThan(1000); // Winner gains points
			expect(losingTeam.score).toBeLessThan(1000); // Loser loses points
			expect(winningTeam.matchCount).toBe(1);
			expect(losingTeam.matchCount).toBe(1);
		}
	});

	it("reverts team scores when match is deleted", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		// Create 4 players and season
		await createPlayers(ctx, 4);
		const season = await client.season.create.mutate({
			name: "Test Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		const seasonPlayers = await client.seasonPlayer.getAll.query({
			seasonSlug: season.slug,
		});

		// Create 2v2 match
		const match = await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 2,
			awayScore: 0,
			homeTeamPlayerIds: [seasonPlayers[0].id, seasonPlayers[1].id],
			awayTeamPlayerIds: [seasonPlayers[2].id, seasonPlayers[3].id],
		});

		// Verify team scores changed
		const teamStandingsAfterCreate = await client.seasonTeam.getStanding.query({
			seasonSlug: season.slug,
		});

		expect(teamStandingsAfterCreate.length).toBe(2);
		const team1ScoreAfterCreate = teamStandingsAfterCreate[0].score;
		const team2ScoreAfterCreate = teamStandingsAfterCreate[1].score;

		// Delete match
		await client.match.remove.mutate({
			seasonSlug: season.slug,
			matchId: match.id,
		});

		// Verify team scores reverted to initial
		const teamStandingsAfterDelete = await client.seasonTeam.getStanding.query({
			seasonSlug: season.slug,
		});

		expect(teamStandingsAfterDelete.length).toBe(2);
		expect(teamStandingsAfterDelete[0].score).toBe(1000);
		expect(teamStandingsAfterDelete[1].score).toBe(1000);
		expect(teamStandingsAfterDelete[0].matchCount).toBe(0);
		expect(teamStandingsAfterDelete[1].matchCount).toBe(0);

		// Verify scores actually changed before deletion
		expect(team1ScoreAfterCreate).not.toBe(1000);
		expect(team2ScoreAfterCreate).not.toBe(1000);
	});

	it("creates a match with 12 players per team", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		await createPlayers(ctx, 24);
		const season = await client.season.create.mutate({
			name: "Test Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		const seasonPlayers = await client.seasonPlayer.getAll.query({
			seasonSlug: season.slug,
		});

		expect(seasonPlayers.length).toBe(24);

		const homePlayers = seasonPlayers.slice(0, 12).map((p) => p.id);
		const awayPlayers = seasonPlayers.slice(12, 24).map((p) => p.id);

		const match = await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 3,
			awayScore: 1,
			homeTeamPlayerIds: homePlayers,
			awayTeamPlayerIds: awayPlayers,
		});

		expect(match).toBeDefined();
		expect(match.homeScore).toBe(3);
		expect(match.awayScore).toBe(1);

		// Verify teams were created
		const teamStandings = await client.seasonTeam.getStanding.query({
			seasonSlug: season.slug,
		});
		expect(teamStandings.length).toBe(2);

		// Verify all players have updated scores
		const updatedPlayers = await client.seasonPlayer.getAll.query({
			seasonSlug: season.slug,
		});
		for (const p of updatedPlayers) {
			expect(p.score).not.toBe(1000);
		}
	});

	it("reuses existing teams for same player combinations", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		// Create 4 players and season
		await createPlayers(ctx, 4);
		const season = await client.season.create.mutate({
			name: "Test Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});

		const seasonPlayers = await client.seasonPlayer.getAll.query({
			seasonSlug: season.slug,
		});

		// Create first 2v2 match
		await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 2,
			awayScore: 1,
			homeTeamPlayerIds: [seasonPlayers[0].id, seasonPlayers[1].id],
			awayTeamPlayerIds: [seasonPlayers[2].id, seasonPlayers[3].id],
		});

		// Create second 2v2 match with same players
		await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 3,
			awayScore: 2,
			homeTeamPlayerIds: [seasonPlayers[0].id, seasonPlayers[1].id],
			awayTeamPlayerIds: [seasonPlayers[2].id, seasonPlayers[3].id],
		});

		// Verify only 2 teams exist (not 4)
		const teamStandings = await client.seasonTeam.getStanding.query({
			seasonSlug: season.slug,
		});

		expect(teamStandings.length).toBe(2);

		// Verify team scores accumulated across both matches
		expect(teamStandings[0].matchCount).toBe(2);
		expect(teamStandings[1].matchCount).toBe(2);
	});
});

describe("match router — fixture seasons", () => {
	async function createFixtureSeason(rounds: number) {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
		await createPlayers(ctx, 2);
		const season = await client.season.create.mutate({
			name: "Fixture Season",
			initialScore: 0,
			scoreType: "3-1-0",
			kFactor: -1,
			rounds,
			startDate: new Date(),
		});
		const fixtures = await client.season.getFixtures.query({ seasonSlug: season.slug });
		return { ctx, client, season, fixtures };
	}

	it("claims the matching fixture when a match is recorded", async () => {
		const { client, season, fixtures } = await createFixtureSeason(1);
		const fixture = fixtures[0]!;

		const created = await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 2,
			awayScore: 1,
			homeTeamPlayerIds: [fixture.homePlayerId],
			awayTeamPlayerIds: [fixture.awayPlayerId],
		});

		const updated = await client.season.getFixtures.query({ seasonSlug: season.slug });
		expect(updated.find((f) => f.id === fixture.id)?.matchId).toBe(created.id);
	});

	it("rejects recording the same fixture twice", async () => {
		const { client, season, fixtures } = await createFixtureSeason(1);
		const fixture = fixtures[0]!;
		const input = {
			seasonSlug: season.slug,
			homeScore: 2,
			awayScore: 1,
			homeTeamPlayerIds: [fixture.homePlayerId],
			awayTeamPlayerIds: [fixture.awayPlayerId],
		};

		await client.match.create.mutate(input);

		await expect(client.match.create.mutate(input)).rejects.toThrow(/match already registered/i);
	});

	it("allows a pairing to be played once per scheduled round", async () => {
		const { client, season, fixtures } = await createFixtureSeason(2);
		expect(fixtures).toHaveLength(2);
		const fixture = fixtures[0]!;
		const input = {
			seasonSlug: season.slug,
			homeScore: 1,
			awayScore: 1,
			homeTeamPlayerIds: [fixture.homePlayerId],
			awayTeamPlayerIds: [fixture.awayPlayerId],
		};

		await client.match.create.mutate(input);
		await client.match.create.mutate(input);

		await expect(client.match.create.mutate(input)).rejects.toThrow(/match already registered/i);
	});

	it("matches the fixture when home and away are swapped", async () => {
		const { client, season, fixtures } = await createFixtureSeason(1);
		const fixture = fixtures[0]!;

		const created = await client.match.create.mutate({
			seasonSlug: season.slug,
			homeScore: 1,
			awayScore: 3,
			homeTeamPlayerIds: [fixture.awayPlayerId],
			awayTeamPlayerIds: [fixture.homePlayerId],
		});

		const updated = await client.season.getFixtures.query({ seasonSlug: season.slug });
		const played = updated.find((f) => f.id === fixture.id);
		expect(played?.matchId).toBe(created.id);
		expect(played?.homeScore).toBe(3);
		expect(played?.awayScore).toBe(1);
	});

	it("updates a played fixture result in place", async () => {
		const { client, season, fixtures } = await createFixtureSeason(1);
		const fixture = fixtures[0]!;

		const created = await client.match.createFromFixture.mutate({
			seasonSlug: season.slug,
			homeScore: 2,
			awayScore: 1,
			fixtureId: fixture.id,
		});

		const updated = await client.match.updateFromFixture.mutate({
			seasonSlug: season.slug,
			homeScore: 1,
			awayScore: 2,
			fixtureId: fixture.id,
		});

		expect(updated?.id).toBe(created.id);

		const seasonFixtures = await client.season.getFixtures.query({ seasonSlug: season.slug });
		const played = seasonFixtures.find((f) => f.id === fixture.id);
		expect(played?.matchId).toBe(created.id);
		expect(played?.homeScore).toBe(1);
		expect(played?.awayScore).toBe(2);

		const standing = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });
		expect(standing.find((p) => p.id === fixture.homePlayerId)?.score).toBe(0);
		expect(standing.find((p) => p.id === fixture.awayPlayerId)?.score).toBe(3);
	});

	it("shifts later match history when an earlier result is edited", async () => {
		const { client, season, fixtures } = await createFixtureSeason(2);
		const [first, second] = fixtures;

		await client.match.createFromFixture.mutate({
			seasonSlug: season.slug,
			homeScore: 1,
			awayScore: 0,
			fixtureId: first!.id,
		});
		const secondMatch = await client.match.createFromFixture.mutate({
			seasonSlug: season.slug,
			homeScore: 0,
			awayScore: 1,
			fixtureId: second!.id,
		});

		await client.match.updateFromFixture.mutate({
			seasonSlug: season.slug,
			homeScore: 0,
			awayScore: 1,
			fixtureId: first!.id,
		});

		const history = await client.match.getById.query({
			seasonSlug: season.slug,
			matchId: secondMatch.id,
		});
		const homeRow = history?.players.find((p) => p.seasonPlayerId === first!.homePlayerId);
		const awayRow = history?.players.find((p) => p.seasonPlayerId === first!.awayPlayerId);
		expect(homeRow?.scoreBefore).toBe(0);
		expect(homeRow?.scoreAfter).toBe(3);
		expect(awayRow?.scoreBefore).toBe(3);
		expect(awayRow?.scoreAfter).toBe(3);

		const standing = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });
		expect(standing.find((p) => p.id === first!.homePlayerId)?.score).toBe(3);
		expect(standing.find((p) => p.id === first!.awayPlayerId)?.score).toBe(3);
	});

	it("removes an earlier fixture match and shifts later history", async () => {
		const { client, season, fixtures } = await createFixtureSeason(2);
		const [first, second] = fixtures;

		const firstMatch = await client.match.createFromFixture.mutate({
			seasonSlug: season.slug,
			homeScore: 1,
			awayScore: 0,
			fixtureId: first!.id,
		});
		const secondMatch = await client.match.createFromFixture.mutate({
			seasonSlug: season.slug,
			homeScore: 1,
			awayScore: 1,
			fixtureId: second!.id,
		});

		await client.match.remove.mutate({ seasonSlug: season.slug, matchId: firstMatch.id });

		const history = await client.match.getById.query({
			seasonSlug: season.slug,
			matchId: secondMatch.id,
		});
		const homeRow = history?.players.find((p) => p.seasonPlayerId === first!.homePlayerId);
		const awayRow = history?.players.find((p) => p.seasonPlayerId === first!.awayPlayerId);
		expect(homeRow?.scoreBefore).toBe(0);
		expect(homeRow?.scoreAfter).toBe(1);
		expect(awayRow?.scoreBefore).toBe(0);
		expect(awayRow?.scoreAfter).toBe(1);

		const standing = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });
		expect(standing.find((p) => p.id === first!.homePlayerId)?.score).toBe(1);
		expect(standing.find((p) => p.id === first!.awayPlayerId)?.score).toBe(1);

		const seasonFixtures = await client.season.getFixtures.query({ seasonSlug: season.slug });
		expect(seasonFixtures.find((f) => f.id === first!.id)?.matchId).toBeNull();
		expect(seasonFixtures.find((f) => f.id === second!.id)?.matchId).toBe(secondMatch.id);
	});

	it("rejects updating a fixture without a match", async () => {
		const { client, season, fixtures } = await createFixtureSeason(1);

		await expect(
			client.match.updateFromFixture.mutate({
				seasonSlug: season.slug,
				homeScore: 1,
				awayScore: 0,
				fixtureId: fixtures[0]!.id,
			})
		).rejects.toThrow(/no match to update/i);
	});
});

describe("match router — pagination", () => {
	it("pages matches newest first and keeps the total for the season", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
		await createPlayers(ctx, 2);

		const season = await client.season.create.mutate({
			name: "Pagination Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: new Date(),
		});
		const seasonPlayers = await client.seasonPlayer.getAll.query({ seasonSlug: season.slug });

		const db = getDb(env.DB);
		const created: string[] = [];
		for (let i = 0; i < 5; i++) {
			const m = await client.match.create.mutate({
				seasonSlug: season.slug,
				homeScore: 2,
				awayScore: 0,
				homeTeamPlayerIds: [seasonPlayers[0].id],
				awayTeamPlayerIds: [seasonPlayers[1].id],
			});
			created.push(m.id);
			await db
				.update(match)
				.set({ createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)) })
				.where(eq(match.id, m.id));
		}

		const newestFirst = [...created].reverse();
		const page = await client.match.getAll.query({ seasonSlug: season.slug, limit: 2, offset: 2 });

		expect(page.total).toBe(5);
		expect(page.matches.map((m) => m.id)).toEqual(newestFirst.slice(2, 4));
		expect(page.matches[0].homeTeam.players).toHaveLength(1);
	});
});
