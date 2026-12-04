import { env } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/db/index";
import { pickDisjointTeams, seedLeague } from "../../src/services/seed";
import { createAuthContext } from "../setup/auth-context-util";

describe("pickDisjointTeams", () => {
	it("skips teams that share a player", () => {
		const teams = [{ players: ["a", "b"] }, { players: ["b", "c"] }, { players: ["c", "d"] }];

		expect(pickDisjointTeams(teams)).toEqual({ home: teams[0], away: teams[2] });
	});

	it("returns undefined when every pair shares a player", () => {
		expect(pickDisjointTeams([{ players: ["a", "b"] }, { players: ["b", "c"] }])).toBeUndefined();
	});
});

describe("seedLeague", () => {
	it("never puts a player on both teams of a match", async () => {
		const ctx = await createAuthContext();
		const db = getDb(env.DB);

		await seedLeague(db, {
			leagueName: "Seed Test",
			leagueSlug: `seed-test-${Date.now()}`,
			memberCount: 5,
			matchCount: 80,
			userId: ctx.user.id,
		});

		const duplicates = await db.all<{ count: number }>(
			sql`SELECT COUNT(*) AS count FROM (SELECT season_player_id, match_id FROM match_player GROUP BY season_player_id, match_id HAVING COUNT(*) > 1)`
		);

		expect(duplicates[0].count).toBe(0);
	});
});
