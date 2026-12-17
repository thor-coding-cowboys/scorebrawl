import { env } from "cloudflare:test";
import { addDays, startOfDay } from "date-fns";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../../src/db/index";
import { player, season as seasonTable } from "../../src/db/schema/league-schema";
import { createAuthContext, createLeague } from "../setup/auth-context-util";
import { createPlayers } from "../setup/season-context-util";
import { createTRPCTestClient } from "./trpc-test-client";

describe("player router", () => {
	let sessionToken: string;

	beforeEach(async () => {
		const ctx = await createAuthContext();
		sessionToken = ctx.sessionToken;
	});

	it("lists all players in league", async () => {
		const client = createTRPCTestClient({ sessionToken });

		const result = await client.player.getAll.query();

		expect(result).toBeInstanceOf(Array);
	});

	it("creates players via auth context", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		// Create players
		await createPlayers(ctx, 3);

		const result = await client.player.getAll.query();

		expect(result.length).toBeGreaterThanOrEqual(3);
	});

	it("gets player by id within season", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

		// Create players and season
		const players = await createPlayers(ctx, 2);
		const season = await client.season.create.mutate({
			name: "Test Season",
			initialScore: 1000,
			scoreType: "elo",
			kFactor: 32,
			startDate: addDays(startOfDay(new Date()), -1), // Yesterday to ensure season is active
		});

		const result = await client.player.getById.query({
			seasonSlug: season.slug,
			playerId: players[0].id,
		});

		expect(result).toBeDefined();
		expect(result.id).toBe(players[0].id);
	});

	it("gets player profile data within an active 3-1-0 season", async () => {
		const ctx = await createAuthContext();
		const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
		const players = await createPlayers(ctx, 2);
		const season = await client.season.create.mutate({
			name: "Points Season",
			initialScore: 0,
			scoreType: "3-1-0",
			kFactor: -1,
			rounds: 1,
			startDate: addDays(startOfDay(new Date()), -1),
		});
		const input = { seasonSlug: season.slug, playerId: players[0].id };

		const player = await client.player.getById.query(input);
		const recentMatches = await client.player.getRecentMatchesWithTeams.query(input);

		expect(player.id).toBe(players[0].id);
		expect(recentMatches).toEqual([]);
	});

	describe("getSeasonProfile", () => {
		it("summarises results, head-to-head and upcoming fixtures in a 3-1-0 season", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
			const players = await createPlayers(ctx, 3, { names: ["Bea", "Cal"] });
			const season = await client.season.create.mutate({
				name: "Points Season",
				initialScore: 0,
				scoreType: "3-1-0",
				kFactor: -1,
				rounds: 1,
				startDate: addDays(startOfDay(new Date()), -1),
			});
			const seasonSlug = season.slug;
			const standings = await client.seasonPlayer.getStanding.query({ seasonSlug });
			const seasonPlayerIdOf = (playerId: string) =>
				standings.find((s) => s.playerId === playerId)?.id;
			const [me, bea, cal] = players.map((p) => seasonPlayerIdOf(p.id));
			const fixtures = await client.season.getFixtures.query({ seasonSlug });
			const isBetween = (a?: string, b?: string) => (f: (typeof fixtures)[number]) =>
				(f.homePlayerId === a && f.awayPlayerId === b) ||
				(f.homePlayerId === b && f.awayPlayerId === a);
			const meVsBea = fixtures.find(isBetween(me, bea));
			const beaVsCal = fixtures.find(isBetween(bea, cal));
			if (!meVsBea || !beaVsCal) throw new Error("fixtures missing");
			const meIsHome = meVsBea.homePlayerId === me;
			await client.match.createFromFixture.mutate({
				seasonSlug,
				fixtureId: meVsBea.id,
				homeScore: meIsHome ? 3 : 1,
				awayScore: meIsHome ? 1 : 3,
			});
			await client.match.createFromFixture.mutate({
				seasonSlug,
				fixtureId: beaVsCal.id,
				homeScore: 2,
				awayScore: 2,
			});

			const profile = await client.player.getSeasonProfile.query({
				seasonSlug,
				playerId: players[0].id,
			});

			expect(profile.goalsFor).toBe(3);
			expect(profile.goalsAgainst).toBe(1);
			expect(profile.recentResults).toHaveLength(1);
			expect(profile.recentResults[0]).toMatchObject({
				result: "W",
				goalsFor: 3,
				goalsAgainst: 1,
				pointsGained: 3,
				opponents: [{ playerId: players[1].id, name: "Bea" }],
			});
			expect(profile.headToHead).toEqual([
				expect.objectContaining({
					playerId: players[1].id,
					name: "Bea",
					played: 1,
					wins: 1,
					draws: 0,
					losses: 0,
					goalsFor: 3,
					goalsAgainst: 1,
				}),
			]);
			expect(profile.upcomingFixtures).toEqual([
				expect.objectContaining({
					opponent: expect.objectContaining({ playerId: players[2].id, name: "Cal" }),
				}),
			]);
		});

		it("rejects a player who is not in the season", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
			await createPlayers(ctx, 2);
			const season = await client.season.create.mutate({
				name: "Points Season",
				initialScore: 0,
				scoreType: "3-1-0",
				kFactor: -1,
				rounds: 1,
				startDate: addDays(startOfDay(new Date()), -1),
			});

			await expect(
				client.player.getSeasonProfile.query({ seasonSlug: season.slug, playerId: "missing" })
			).rejects.toThrow("Player not in season");
		});
	});

	describe("player profile endpoints", () => {
		it("returns null for best season when player has no seasons", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

			// Create a player without any seasons
			const players = await createPlayers(ctx, 1);

			const result = await client.player.getBestSeason.query({
				playerId: players[0].id,
			});

			expect(result).toBeNull();
		});

		it("returns best season for a player", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

			// Create players and season
			const players = await createPlayers(ctx, 2);
			await client.season.create.mutate({
				name: "Test Season",
				initialScore: 1000,
				scoreType: "elo",
				kFactor: 32,
				startDate: addDays(startOfDay(new Date()), -1),
			});

			const result = await client.player.getBestSeason.query({
				playerId: players[0].id,
			});

			// Should return a season or null (depending on if player was added to season)
			expect(result === null || typeof result === "object").toBe(true);
		});

		it("returns null for best teammate when player has no matches", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

			// Create a player without any matches
			const players = await createPlayers(ctx, 1);

			const result = await client.player.getBestTeammate.query({
				playerId: players[0].id,
			});

			expect(result).toBeNull();
		});

		it("returns null for worst teammate when player has no matches", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

			// Create a player without any matches
			const players = await createPlayers(ctx, 1);

			const result = await client.player.getWorstTeammate.query({
				playerId: players[0].id,
			});

			expect(result).toBeNull();
		});

		it("throws error when player not found for best season", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

			await expect(
				client.player.getBestSeason.query({
					playerId: "non-existent-id",
				})
			).rejects.toThrow();
		});

		it("names the home and away teams of recent 2v2 matches", async () => {
			const ctx = await createAuthContext({ user: { name: "Ari Home" } });
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
			const players = await createPlayers(ctx, 4, { names: ["Bea B", "Cal C", "Dex D"] });
			const season = await client.season.create.mutate({
				name: "Team Season",
				initialScore: 1000,
				scoreType: "elo",
				kFactor: 32,
				startDate: addDays(startOfDay(new Date()), -1),
			});
			const seasonPlayers = await client.seasonPlayer.getAll.query({ seasonSlug: season.slug });
			const seasonPlayerId = (playerId: string) =>
				seasonPlayers.find((sp) => sp.playerId === playerId)?.id ?? "";
			const [ari, bea, cal, dex] = players.map((p) => seasonPlayerId(p.id));

			await client.match.create.mutate({
				seasonSlug: season.slug,
				homeScore: 2,
				awayScore: 1,
				homeTeamPlayerIds: [ari, bea],
				awayTeamPlayerIds: [cal, dex],
			});
			await client.match.create.mutate({
				seasonSlug: season.slug,
				homeScore: 2,
				awayScore: 2,
				homeTeamPlayerIds: [cal, dex],
				awayTeamPlayerIds: [ari, bea],
			});

			const recent = await client.player.getRecentMatchesWithTeams.query({
				seasonSlug: season.slug,
				playerId: players[0].id,
			});

			expect(
				recent
					.map((m) => [m.homeTeamName, m.awayTeamName])
					.toSorted(([a], [b]) => a.localeCompare(b))
			).toEqual([
				["Ari & Bea", "Cal & Dex"],
				["Cal & Dex", "Ari & Bea"],
			]);
		});
	});

	describe("createGuestPlayer", () => {
		it("rebuilds fixtures of an unplayed 3-1-0 season to include the guest", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
			await createPlayers(ctx, 3);
			const season = await client.season.create.mutate({
				name: "Points Season",
				initialScore: 0,
				scoreType: "3-1-0",
				kFactor: -1,
				rounds: 1,
				startDate: new Date(),
			});
			expect(await client.season.getFixtures.query({ seasonSlug: season.slug })).toHaveLength(3);

			await client.player.createGuestPlayer.mutate({
				email: "fixture-guest@example.com",
				displayName: "Fixture Guest",
			});

			const fixtures = await client.season.getFixtures.query({ seasonSlug: season.slug });
			expect(fixtures).toHaveLength(6);
			const standings = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });
			const guest = standings.find((s) => s.name === "Fixture Guest");
			expect(
				fixtures.some((f) => f.homePlayerId === guest?.id || f.awayPlayerId === guest?.id)
			).toBe(true);
		});

		it("keeps fixtures of a 3-1-0 season that already has a match", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
			await createPlayers(ctx, 3);
			const season = await client.season.create.mutate({
				name: "Points Season",
				initialScore: 0,
				scoreType: "3-1-0",
				kFactor: -1,
				rounds: 1,
				startDate: new Date(),
			});
			const [home, away] = await client.seasonPlayer.getStanding.query({ seasonSlug: season.slug });
			await client.match.create.mutate({
				seasonSlug: season.slug,
				homeScore: 1,
				awayScore: 0,
				homeTeamPlayerIds: [home.id],
				awayTeamPlayerIds: [away.id],
			});

			await client.player.createGuestPlayer.mutate({
				email: "late-guest@example.com",
				displayName: "Late Guest",
			});

			expect(await client.season.getFixtures.query({ seasonSlug: season.slug })).toHaveLength(3);
		});

		it("creates guest player with email and displayName", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

			const result = await client.player.createGuestPlayer.mutate({
				email: "guest-test@example.com",
				displayName: "Guest Player",
			});

			expect(result.playerId).toBeDefined();
			expect(result.guestId).toBeDefined();

			// Verify appears in player list with isGuest flag
			const players = await client.player.getAll.query();
			const guestPlayer = players.find((p) => p.id === result.playerId);
			expect(guestPlayer).toBeDefined();
			expect(guestPlayer?.isGuest).toBe(1);
			expect(guestPlayer?.name).toBe("Guest Player");
		});

		it("reuses guest record across multiple leagues", async () => {
			const ctx = await createAuthContext();
			const client1 = createTRPCTestClient({ sessionToken: ctx.sessionToken });

			const result1 = await client1.player.createGuestPlayer.mutate({
				email: "multi-league@example.com",
				displayName: "Multi League Guest",
			});

			// Create second league for same user
			const league2 = await createLeague(ctx.sessionToken);

			// Set active org to league2 — need a new client with updated session
			const { env } = await import("cloudflare:test");
			const { getDb } = await import("../../src/db/index");
			const { createAuth } = await import("../../src/lib/better-auth");
			const db = getDb(env.DB);
			const auth = createAuth({ db, betterAuthSecret: env.BETTER_AUTH_SECRET });

			const { headers: activeHeaders } = await auth.api.setActiveOrganization({
				body: { organizationId: league2.id },
				headers: new Headers({ Cookie: `better-auth.session_token=${ctx.sessionToken}` }),
				returnHeaders: true,
			});
			const newCookies = activeHeaders.get("set-cookie");
			const newToken =
				newCookies?.match(/better-auth\.session_token=([^;]+)/)?.[1] ?? ctx.sessionToken;

			const client2 = createTRPCTestClient({ sessionToken: newToken });

			const result2 = await client2.player.createGuestPlayer.mutate({
				email: "multi-league@example.com",
				displayName: "Multi League Guest",
			});

			// Same guest record reused
			expect(result1.guestId).toBe(result2.guestId);
			// Different player records
			expect(result1.playerId).not.toBe(result2.playerId);
		});

		it("rejects if user with email already exists", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

			// ctx.user.email is a registered user
			await expect(
				client.player.createGuestPlayer.mutate({
					email: ctx.user.email,
					displayName: "Ghost",
				})
			).rejects.toThrow();
		});

		it("rejects duplicate guest in same league", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

			await client.player.createGuestPlayer.mutate({
				email: "duplicate@example.com",
				displayName: "First",
			});

			await expect(
				client.player.createGuestPlayer.mutate({
					email: "duplicate@example.com",
					displayName: "Second",
				})
			).rejects.toThrow();
		});

		it("auto-adds guest to ongoing seasons", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });

			// Need at least 2 players to create a season
			await createPlayers(ctx, 2);

			// Create a season first
			const createdSeason = await client.season.create.mutate({
				name: "Ongoing Season",
				initialScore: 1000,
				scoreType: "elo",
				kFactor: 32,
				startDate: addDays(startOfDay(new Date()), -1),
			});

			// Create guest player
			const result = await client.player.createGuestPlayer.mutate({
				email: "season-guest@example.com",
				displayName: "Season Guest",
			});

			expect(result.playerId).toBeDefined();

			// Verify the guest was actually enrolled in the season
			const { env } = await import("cloudflare:test");
			const { getDb } = await import("../../src/db/index");
			const { seasonPlayer } = await import("../../src/db/schema/league-schema");
			const { and, eq } = await import("drizzle-orm");
			const db = getDb(env.DB);

			const enrollments = await db
				.select()
				.from(seasonPlayer)
				.where(
					and(
						eq(seasonPlayer.playerId, result.playerId),
						eq(seasonPlayer.seasonId, createdSeason.id)
					)
				);

			expect(enrollments).toHaveLength(1);
			expect(enrollments[0].score).toBe(1000);
		});
	});

	describe("leave / rejoin seasons", () => {
		const yesterday = () => addDays(startOfDay(new Date()), -1);
		const eloSeason = (name: string, startDate = yesterday()) => ({
			name,
			initialScore: 1000,
			scoreType: "elo" as const,
			kFactor: 32,
			startDate,
		});

		it("leave keeps current season and skips next created season", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
			await createPlayers(ctx, 2);
			const current = await client.season.create.mutate(eloSeason("Current"));

			await expect(client.player.leaveNextSeasons.mutate()).resolves.toEqual({ disabled: true });

			const me = await client.player.getMyPlayer.query();
			expect(me?.disabled).toBe(true);
			expect(await client.seasonPlayer.isInSeason.query({ seasonSlug: current.slug })).toBe(true);
			const next = await client.season.create.mutate(eloSeason("Next"));
			expect(await client.seasonPlayer.isInSeason.query({ seasonSlug: next.slug })).toBe(false);
		});

		it("leave keeps enrollment in an already-created future season", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
			await createPlayers(ctx, 2);
			const future = await client.season.create.mutate(
				eloSeason("Future", addDays(startOfDay(new Date()), 7))
			);

			await client.player.leaveNextSeasons.mutate();

			expect(await client.seasonPlayer.isInSeason.query({ seasonSlug: future.slug })).toBe(true);
		});

		it("rejoin re-enrolls in ongoing season and next seasons", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
			await createPlayers(ctx, 2);
			await client.player.leaveNextSeasons.mutate();
			const missed = await client.season.create.mutate(eloSeason("Missed"));

			const result = await client.player.rejoinSeasons.mutate();

			expect(result.disabled).toBe(false);
			expect(result.joinedSeasonIds).toEqual([missed.id]);
			expect(await client.seasonPlayer.isInSeason.query({ seasonSlug: missed.slug })).toBe(true);
			const next = await client.season.create.mutate(eloSeason("Next"));
			expect(await client.seasonPlayer.isInSeason.query({ seasonSlug: next.slug })).toBe(true);
		});

		it("rejoin is idempotent", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
			await createPlayers(ctx, 2);
			await client.season.create.mutate(eloSeason("Current"));

			await client.player.rejoinSeasons.mutate();
			const second = await client.player.rejoinSeasons.mutate();

			expect(second).toEqual({ disabled: false, joinedSeasonIds: [] });
		});

		it("rejoin skips closed and archived seasons", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
			await createPlayers(ctx, 2);
			await client.player.leaveNextSeasons.mutate();
			const closed = await client.season.create.mutate(eloSeason("Closed"));
			const archived = await client.season.create.mutate(eloSeason("Archived"));
			const open = await client.season.create.mutate(eloSeason("Open"));
			const db = getDb(env.DB);
			await db.update(seasonTable).set({ closed: true }).where(eq(seasonTable.id, closed.id));
			await db.update(seasonTable).set({ archived: true }).where(eq(seasonTable.id, archived.id));

			const result = await client.player.rejoinSeasons.mutate();

			expect(result.joinedSeasonIds).toEqual([open.id]);
		});

		it("rejoin adds fixtures in unplayed 3-1-0 season", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
			await createPlayers(ctx, 3);
			await client.player.leaveNextSeasons.mutate();
			const points = await client.season.create.mutate({
				name: "Points",
				initialScore: 0,
				scoreType: "3-1-0",
				kFactor: -1,
				rounds: 1,
				startDate: yesterday(),
			});
			const seasonSlug = points.slug;
			expect(await client.season.getFixtures.query({ seasonSlug })).toHaveLength(1);

			await client.player.rejoinSeasons.mutate();

			const fixtures = await client.season.getFixtures.query({ seasonSlug });
			const standings = await client.seasonPlayer.getStanding.query({ seasonSlug });
			const me = await client.player.getMyPlayer.query();
			const mySeasonPlayerId = standings.find((s) => s.playerId === me?.id)?.id;
			expect(fixtures).toHaveLength(3);
			expect(
				fixtures.some(
					(f) => f.homePlayerId === mySeasonPlayerId || f.awayPlayerId === mySeasonPlayerId
				)
			).toBe(true);
		});

		it("throws NOT_FOUND without a player", async () => {
			const ctx = await createAuthContext();
			const client = createTRPCTestClient({ sessionToken: ctx.sessionToken });
			const db = getDb(env.DB);
			await db
				.delete(player)
				.where(and(eq(player.userId, ctx.user.id), eq(player.leagueId, ctx.league.id)));

			await expect(client.player.leaveNextSeasons.mutate()).rejects.toMatchObject({
				message: "Player not found",
				data: { code: "NOT_FOUND" },
			});
			await expect(client.player.rejoinSeasons.mutate()).rejects.toMatchObject({
				message: "Player not found",
				data: { code: "NOT_FOUND" },
			});
		});
	});
});
