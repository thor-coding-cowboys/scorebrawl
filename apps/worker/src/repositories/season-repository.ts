import { and, asc, desc, eq, getTableColumns, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { newId } from "@coding-cowboys/scorebrawl-util/id-util";
import type { DrizzleDB, TransactionClient } from "../db";
import { withTransaction } from "../db";
import { league as organization } from "../db/schema/auth-schema";
import {
	season,
	seasonPlayer,
	fixture,
	leagueTeam,
	player,
	type scoreType,
	match,
} from "../db/schema/league-schema";
import { slugifyWithCustomReplacement } from "@coding-cowboys/scorebrawl-core/slug";

export interface SeasonCreateInput {
	id?: string;
	name: string;
	slug?: string;
	initialScore: number;
	scoreType: (typeof scoreType)[number];
	kFactor: number;
	startDate: Date;
	endDate?: Date;
	rounds?: number;
	leagueId: string;
	userId: string;
}

export interface SeasonEditInput {
	seasonId: string;
	name?: string;
	startDate?: Date;
	endDate?: Date;
	slug?: string;
	initialScore?: number;
	scoreType?: (typeof scoreType)[number];
	kFactor?: number;
	rounds?: number | null;
	userId: string;
}

export const getCountInfo = async ({ db, seasonSlug }: { db: DrizzleDB; seasonSlug: string }) => {
	const [counts] = await db
		.select({
			matchCount: sql<number>`(
				SELECT count(*) FROM ${match}
				INNER JOIN ${season} s ON ${match.seasonId} = s.id
				WHERE s.slug = ${seasonSlug}
			)`,
			teamCount: sql<number>`(
				SELECT count(*) FROM ${leagueTeam}
				WHERE ${leagueTeam.leagueId} = (SELECT s.league_id FROM ${season} s WHERE s.slug = ${seasonSlug})
			)`,
			playerCount: sql<number>`(
				SELECT count(*) FROM ${seasonPlayer}
				INNER JOIN ${season} s ON ${seasonPlayer.seasonId} = s.id
				WHERE s.slug = ${seasonSlug}
			)`,
		})
		.from(sql`(SELECT 1)`);

	return {
		matchCount: counts?.matchCount || 0,
		teamCount: counts?.teamCount || 0,
		playerCount: counts?.playerCount || 0,
	};
};

export const getCountInfoById = async ({ db, seasonId }: { db: DrizzleDB; seasonId: string }) => {
	const [counts] = await db
		.select({
			matchCount: sql<number>`(
				SELECT count(*) FROM ${match}
				WHERE ${match.seasonId} = ${seasonId}
			)`,
			teamCount: sql<number>`(
				SELECT count(*) FROM ${leagueTeam}
				WHERE ${leagueTeam.leagueId} = (SELECT s.league_id FROM ${season} s WHERE s.id = ${seasonId})
			)`,
			playerCount: sql<number>`(
				SELECT count(*) FROM ${seasonPlayer}
				WHERE ${seasonPlayer.seasonId} = ${seasonId}
			)`,
		})
		.from(sql`(SELECT 1)`);

	return {
		matchCount: counts?.matchCount || 0,
		teamCount: counts?.teamCount || 0,
		playerCount: counts?.playerCount || 0,
	};
};

export const getById = async ({ db, seasonId }: { db: DrizzleDB; seasonId: string }) => {
	const [comp] = await db.select().from(season).where(eq(season.id, seasonId));
	if (!comp) {
		throw new Error("Season not found");
	}
	return comp;
};

export const getBySlug = async ({
	db,
	seasonSlug,
	leagueId,
}: {
	db: DrizzleDB;
	seasonSlug: string;
	leagueId?: string;
}) => {
	const whereConditions = [eq(season.slug, seasonSlug)];
	if (leagueId) {
		whereConditions.push(eq(season.leagueId, leagueId));
	}

	const [comp] = await db
		.select()
		.from(season)
		.where(and(...whereConditions));

	if (!comp) {
		throw new Error("Season not found");
	}
	return comp;
};

export const findActive = async ({ db, leagueId }: { db: DrizzleDB; leagueId: string }) => {
	const now = new Date();
	const [comp] = await db
		.select(getTableColumns(season))
		.from(season)
		.innerJoin(organization, eq(organization.id, season.leagueId))
		.where(
			and(
				eq(season.leagueId, leagueId),
				eq(season.closed, false),
				lt(season.startDate, now),
				or(isNull(season.endDate), gt(season.endDate, now))
			)
		);
	return comp ?? null;
};

export const findAllActive = async ({ db, leagueId }: { db: DrizzleDB; leagueId: string }) => {
	const now = new Date();
	return db
		.select(getTableColumns(season))
		.from(season)
		.innerJoin(organization, eq(organization.id, season.leagueId))
		.where(
			and(
				eq(season.leagueId, leagueId),
				eq(season.closed, false),
				lt(season.startDate, now),
				or(isNull(season.endDate), gt(season.endDate, now))
			)
		)
		.orderBy(desc(season.startDate));
};

export const getAll = async ({ db, leagueId }: { db: DrizzleDB; leagueId: string }) =>
	db
		.select(getTableColumns(season))
		.from(season)
		.where(eq(season.leagueId, leagueId))
		.orderBy(desc(season.startDate));

export const update = async ({
	db,
	userId,
	seasonId,
	...rest
}: SeasonEditInput & { db: DrizzleDB | TransactionClient }) => {
	const now = new Date();
	const [comp] = await db
		.update(season)
		.set({
			updatedAt: now,
			updatedBy: userId,
			...rest,
		})
		.where(eq(season.id, seasonId))
		.returning();

	return comp;
};

export const updateClosedStatus = async ({
	db,
	seasonId,
	userId,
	closed,
}: {
	db: DrizzleDB;
	seasonId: string;
	userId: string;
	closed: boolean;
}) => {
	const now = new Date();
	const [comp] = await db
		.update(season)
		.set({
			closed,
			updatedAt: now,
			updatedBy: userId,
		})
		.where(eq(season.id, seasonId))
		.returning();

	return comp;
};

const FIXTURE_BATCH_SIZE = 10;

const buildRoundRobinFixtures = ({
	seasonId,
	seasonPlayerIds,
	rounds,
	now,
}: {
	seasonId: string;
	seasonPlayerIds: string[];
	rounds: number;
	now: Date;
}) => {
	const fixturesList: (typeof fixture.$inferInsert)[] = [];
	const playersList: Array<string | null> = [...seasonPlayerIds];
	if (playersList.length % 2 !== 0) {
		playersList.push(null);
	}

	const totalPlayers = playersList.length;
	const matchesPerRound = totalPlayers / 2;
	const roundsPerCompleteTournament = totalPlayers - 1;

	for (let tournament = 0; tournament < rounds; tournament++) {
		let tournamentPlayers = [...playersList];

		for (let roundNum = 0; roundNum < roundsPerCompleteTournament; roundNum++) {
			const actualRound = tournament * roundsPerCompleteTournament + roundNum;

			for (let i = 0; i < matchesPerRound; i++) {
				const homeId = tournamentPlayers[i];
				const awayId = tournamentPlayers[totalPlayers - 1 - i];

				if (homeId !== null && awayId !== null) {
					fixturesList.push({
						id: newId("fixture"),
						homePlayerId: tournament % 2 === 0 ? homeId : awayId,
						awayPlayerId: tournament % 2 === 0 ? awayId : homeId,
						seasonId,
						round: actualRound + 1,
						createdAt: now,
						updatedAt: now,
						matchId: null,
						deletedAt: null,
					});
				}
			}

			tournamentPlayers = [
				tournamentPlayers[0],
				tournamentPlayers[totalPlayers - 1],
				...tournamentPlayers.slice(1, totalPlayers - 1),
			];
		}
	}

	return fixturesList;
};

const insertFixtures = async (
	db: DrizzleDB | TransactionClient,
	fixtures: (typeof fixture.$inferInsert)[]
) => {
	for (let i = 0; i < fixtures.length; i += FIXTURE_BATCH_SIZE) {
		await db.insert(fixture).values(fixtures.slice(i, i + FIXTURE_BATCH_SIZE));
	}
};

export const rebuildFixturesForUnplayedSeasons = async ({
	db,
	seasonIds,
}: {
	db: DrizzleDB | TransactionClient;
	seasonIds: string[];
}) => {
	if (seasonIds.length === 0) return;

	const unplayedSeasons = await db
		.select({ id: season.id, scoreType: season.scoreType, rounds: season.rounds })
		.from(season)
		.where(
			and(
				inArray(season.id, seasonIds),
				sql`NOT EXISTS (SELECT 1 FROM ${match} WHERE ${match.seasonId} = ${season.id})`
			)
		);
	if (unplayedSeasons.length === 0) return;

	const unplayedSeasonIds = unplayedSeasons.map((s) => s.id);
	await db.delete(fixture).where(inArray(fixture.seasonId, unplayedSeasonIds));

	const pointsSeasons = unplayedSeasons.filter(
		(s) => s.scoreType === "3-1-0" && s.rounds !== null && s.rounds > 0
	);
	if (pointsSeasons.length === 0) return;

	const seasonPlayers = await db
		.select({ id: seasonPlayer.id, seasonId: seasonPlayer.seasonId })
		.from(seasonPlayer)
		.where(
			and(
				inArray(
					seasonPlayer.seasonId,
					pointsSeasons.map((s) => s.id)
				),
				eq(seasonPlayer.disabled, false)
			)
		)
		.orderBy(asc(seasonPlayer.createdAt), asc(seasonPlayer.id));

	const now = new Date();
	await insertFixtures(
		db,
		pointsSeasons.flatMap((s) =>
			buildRoundRobinFixtures({
				seasonId: s.id,
				seasonPlayerIds: seasonPlayers.filter((sp) => sp.seasonId === s.id).map((sp) => sp.id),
				rounds: s.rounds ?? 0,
				now,
			})
		)
	);
};

export const enrollPlayerInOpenSeasons = async ({
	db,
	playerId,
	leagueId,
}: {
	db: DrizzleDB | TransactionClient;
	playerId: string;
	leagueId: string;
}) => {
	const now = new Date();
	const missingSeasons = await db
		.select({ id: season.id, initialScore: season.initialScore })
		.from(season)
		.leftJoin(
			seasonPlayer,
			and(eq(seasonPlayer.seasonId, season.id), eq(seasonPlayer.playerId, playerId))
		)
		.where(
			and(
				eq(season.leagueId, leagueId),
				eq(season.closed, false),
				eq(season.archived, false),
				or(gt(season.endDate, now), isNull(season.endDate)),
				isNull(seasonPlayer.id)
			)
		);
	if (missingSeasons.length === 0) return [];

	const values = missingSeasons.map((s) => ({
		id: newId("seasonPlayer"),
		seasonId: s.id,
		playerId,
		score: s.initialScore,
		disabled: false,
		createdAt: now,
		updatedAt: now,
	}));
	const SEASON_PLAYER_BATCH_SIZE = 10;
	for (let i = 0; i < values.length; i += SEASON_PLAYER_BATCH_SIZE) {
		await db.insert(seasonPlayer).values(values.slice(i, i + SEASON_PLAYER_BATCH_SIZE));
	}

	const seasonIds = missingSeasons.map((s) => s.id);
	await rebuildFixturesForUnplayedSeasons({ db, seasonIds });
	return seasonIds;
};

export const resetSeasonPlayerScores = async ({
	db,
	seasonId,
	score,
}: {
	db: DrizzleDB | TransactionClient;
	seasonId: string;
	score: number;
}) => {
	await db
		.update(seasonPlayer)
		.set({ score, updatedAt: new Date() })
		.where(eq(seasonPlayer.seasonId, seasonId));
};

export const create = async ({ db, ...input }: SeasonCreateInput & { db: DrizzleDB }) => {
	const slug = input.slug || (await slugifySeasonName({ db, name: input.name }));
	const now = new Date();
	const seasonId = input.id ?? newId("season");

	return withTransaction(db, async (tx) => {
		const isEloBased = input.scoreType === "elo" || input.scoreType === "1-v-n-elo";
		const values = isEloBased
			? {
					id: seasonId,
					name: input.name,
					slug,
					leagueId: input.leagueId,
					startDate: input.startDate,
					endDate: input.endDate ?? null,
					initialScore: input.initialScore,
					kFactor: input.kFactor,
					scoreType: input.scoreType as (typeof scoreType)[number],
					rounds: null,
					createdAt: now,
					updatedAt: now,
					createdBy: input.userId,
					updatedBy: input.userId,
					archived: false,
					closed: false,
				}
			: {
					id: seasonId,
					name: input.name,
					slug,
					leagueId: input.leagueId,
					startDate: input.startDate,
					endDate: input.endDate ?? null,
					initialScore: 0,
					kFactor: -1,
					rounds: input.rounds ?? null,
					scoreType: "3-1-0" as const,
					createdAt: now,
					updatedAt: now,
					createdBy: input.userId,
					updatedBy: input.userId,
					archived: false,
					closed: false,
				};

		const comps = await tx.insert(season).values(values).returning();
		const comp = comps[0];

		// Get all enabled players from organization and create season players
		const players = await tx
			.select({ id: player.id })
			.from(player)
			.where(and(eq(player.leagueId, input.leagueId), eq(player.disabled, false)));

		const seasonPlayerValues = players.map((p) => ({
			id: newId("seasonPlayer"),
			disabled: false,
			score: comp.initialScore,
			playerId: p.id,
			seasonId: comp.id,
			createdAt: now,
			updatedAt: now,
		}));

		if (seasonPlayerValues.length > 0) {
			const SEASON_PLAYER_BATCH_SIZE = 10;
			for (let i = 0; i < seasonPlayerValues.length; i += SEASON_PLAYER_BATCH_SIZE) {
				const batch = seasonPlayerValues.slice(i, i + SEASON_PLAYER_BATCH_SIZE);
				await tx.insert(seasonPlayer).values(batch);
			}
		}

		if (input.scoreType === "3-1-0" && input.rounds && input.rounds > 0) {
			await insertFixtures(
				tx,
				buildRoundRobinFixtures({
					seasonId: comp.id,
					seasonPlayerIds: seasonPlayerValues.map((sp) => sp.id),
					rounds: input.rounds,
					now,
				})
			);
		}

		return comp;
	});
};

export const findFixtures = async ({ db, seasonId }: { db: DrizzleDB; seasonId: string }) => {
	return db
		.select({
			id: fixture.id,
			round: fixture.round,
			seasonId: fixture.seasonId,
			matchId: fixture.matchId,
			homePlayerId: fixture.homePlayerId,
			awayPlayerId: fixture.awayPlayerId,
			createdAt: fixture.createdAt,
			updatedAt: fixture.updatedAt,
			homeScore: match.homeScore,
			awayScore: match.awayScore,
		})
		.from(fixture)
		.leftJoin(match, eq(fixture.matchId, match.id))
		.where(eq(fixture.seasonId, seasonId))
		.orderBy(asc(fixture.round), asc(fixture.createdAt), asc(fixture.homePlayerId));
};

export const findFixtureById = async ({
	db,
	seasonId,
	fixtureId,
}: {
	db: DrizzleDB;
	seasonId: string;
	fixtureId: string;
}) => {
	const [f] = await db
		.select()
		.from(fixture)
		.where(and(eq(fixture.seasonId, seasonId), eq(fixture.id, fixtureId)))
		.limit(1);
	return f;
};

export const findUnplayedFixtureForMatchup = async ({
	db,
	seasonId,
	homeTeamPlayerIds,
	awayTeamPlayerIds,
}: {
	db: DrizzleDB;
	seasonId: string;
	homeTeamPlayerIds: string[];
	awayTeamPlayerIds: string[];
}) => {
	if (homeTeamPlayerIds.length !== 1 || awayTeamPlayerIds.length !== 1) return undefined;

	const [homePlayerId] = homeTeamPlayerIds;
	const [awayPlayerId] = awayTeamPlayerIds;

	const [f] = await db
		.select()
		.from(fixture)
		.where(
			and(
				eq(fixture.seasonId, seasonId),
				isNull(fixture.matchId),
				or(
					and(eq(fixture.homePlayerId, homePlayerId), eq(fixture.awayPlayerId, awayPlayerId)),
					and(eq(fixture.homePlayerId, awayPlayerId), eq(fixture.awayPlayerId, homePlayerId))
				)
			)
		)
		.orderBy(asc(fixture.round), asc(fixture.createdAt))
		.limit(1);
	return f;
};

export const assignMatchToFixture = async ({
	db,
	seasonId,
	fixtureId,
	matchId,
}: {
	db: DrizzleDB;
	seasonId: string;
	fixtureId: string;
	matchId: string;
}) => {
	const [assigned] = await db
		.update(fixture)
		.set({ matchId })
		.where(and(eq(fixture.seasonId, seasonId), eq(fixture.id, fixtureId), isNull(fixture.matchId)))
		.returning({ id: fixture.id });
	return assigned;
};

export const slugifySeasonName = async ({ db, name }: { db: DrizzleDB; name: string }) => {
	const rootSlug = slugifyWithCustomReplacement(name);

	const findAvailableSlug = async (counter = 0): Promise<string> => {
		const checkBatchSize = 10;
		const slugsToCheck = Array.from({ length: checkBatchSize }, (_, i) => {
			const index = counter + i;
			return index === 0 ? rootSlug : `${rootSlug}-${index}`;
		});

		// Single query to check all slugs at once
		const existingSlugs = await db
			.select({ slug: season.slug })
			.from(season)
			.where(sql`${season.slug} IN ${slugsToCheck}`);

		const existingSet = new Set(existingSlugs.map((r) => r.slug));
		const availableSlug = slugsToCheck.find((slug) => !existingSet.has(slug));

		if (availableSlug) {
			return availableSlug;
		}

		return findAvailableSlug(counter + checkBatchSize);
	};

	return findAvailableSlug();
};

export const getHighlights = async ({ db, seasonId }: { db: DrizzleDB; seasonId: string }) => {
	const [streakRows, upsetRows, gainRows, marginRows] = await Promise.all([
		db.all<{ seasonPlayerId: string; length: number }>(sql`
			SELECT season_player_id as seasonPlayerId, COUNT(*) as length
			FROM (
				SELECT
					mp.season_player_id,
					mp.result,
					ROW_NUMBER() OVER (PARTITION BY mp.season_player_id ORDER BY mp.created_at, mp.rowid)
						- ROW_NUMBER() OVER (PARTITION BY mp.season_player_id, mp.result ORDER BY mp.created_at, mp.rowid) as grp
				FROM match_player mp
				INNER JOIN season_player sp ON mp.season_player_id = sp.id
				WHERE sp.season_id = ${seasonId}
			)
			WHERE result = 'W'
			GROUP BY season_player_id, grp
			ORDER BY length DESC
			LIMIT 1
		`),
		db.all<{
			matchId: string;
			homeScore: number;
			awayScore: number;
			winnerOdds: number;
			homeIds: string | null;
			awayIds: string | null;
		}>(sql`
			SELECT
				u.id as matchId,
				u.home_score as homeScore,
				u.away_score as awayScore,
				u.winner_odds as winnerOdds,
				GROUP_CONCAT(CASE WHEN mp.home_team = 1 THEN mp.season_player_id END) as homeIds,
				GROUP_CONCAT(CASE WHEN mp.home_team = 0 THEN mp.season_player_id END) as awayIds
			FROM (
				SELECT
					m.id,
					m.home_score,
					m.away_score,
					CASE WHEN m.home_score > m.away_score THEN m.home_expected_elo ELSE m.away_expected_elo END as winner_odds
				FROM match m
				WHERE m.season_id = ${seasonId}
					AND m.home_score != m.away_score
					AND m.home_expected_elo IS NOT NULL
					AND m.away_expected_elo IS NOT NULL
				ORDER BY winner_odds ASC
				LIMIT 1
			) u
			INNER JOIN match_player mp ON mp.match_id = u.id
			GROUP BY u.id
		`),
		db.all<{ seasonPlayerId: string; gain: number }>(sql`
			SELECT mp.season_player_id as seasonPlayerId, mp.score_after - mp.score_before as gain
			FROM match_player mp
			INNER JOIN season_player sp ON mp.season_player_id = sp.id
			WHERE sp.season_id = ${seasonId} AND mp.score_before >= 0 AND mp.score_after >= 0
			ORDER BY gain DESC
			LIMIT 1
		`),
		db.all<{
			homeScore: number;
			awayScore: number;
			homeIds: string | null;
			awayIds: string | null;
		}>(sql`
			SELECT
				u.home_score as homeScore,
				u.away_score as awayScore,
				GROUP_CONCAT(CASE WHEN mp.home_team = 1 THEN mp.season_player_id END) as homeIds,
				GROUP_CONCAT(CASE WHEN mp.home_team = 0 THEN mp.season_player_id END) as awayIds
			FROM (
				SELECT m.id, m.home_score, m.away_score
				FROM match m
				WHERE m.season_id = ${seasonId} AND m.home_score != m.away_score
				ORDER BY ABS(m.home_score - m.away_score) DESC, m.created_at DESC
				LIMIT 1
			) u
			INNER JOIN match_player mp ON mp.match_id = u.id
			GROUP BY u.id
		`),
	]);

	const upset = upsetRows[0];
	const margin = marginRows[0];
	return {
		longestWinStreak: streakRows[0] ?? null,
		biggestUpset: upset
			? {
					matchId: upset.matchId,
					homeScore: upset.homeScore,
					awayScore: upset.awayScore,
					winnerOdds: upset.winnerOdds,
					homeSeasonPlayerIds: upset.homeIds?.split(",") ?? [],
					awaySeasonPlayerIds: upset.awayIds?.split(",") ?? [],
				}
			: null,
		biggestGain: gainRows[0] && gainRows[0].gain > 0 ? gainRows[0] : null,
		biggestWin: margin
			? {
					homeScore: margin.homeScore,
					awayScore: margin.awayScore,
					homeSeasonPlayerIds: margin.homeIds?.split(",") ?? [],
					awaySeasonPlayerIds: margin.awayIds?.split(",") ?? [],
				}
			: null,
	};
};

export const getChampionStats = async ({
	db,
	seasonPlayerId,
}: {
	db: DrizzleDB;
	seasonPlayerId: string;
}) => {
	const [peakRows, streakRows, winRows] = await Promise.all([
		db.all<{ peakScore: number | null }>(sql`
			SELECT MAX(score_after) as peakScore
			FROM match_player
			WHERE season_player_id = ${seasonPlayerId} AND score_after >= 0
		`),
		db.all<{ length: number }>(sql`
			SELECT COUNT(*) as length
			FROM (
				SELECT
					result,
					ROW_NUMBER() OVER (ORDER BY created_at, rowid)
						- ROW_NUMBER() OVER (PARTITION BY result ORDER BY created_at, rowid) as grp
				FROM match_player
				WHERE season_player_id = ${seasonPlayerId}
			)
			WHERE result = 'W'
			GROUP BY grp
			ORDER BY length DESC
			LIMIT 1
		`),
		db.all<{ homeScore: number; awayScore: number; opponentIds: string | null }>(sql`
			SELECT
				u.home_score as homeScore,
				u.away_score as awayScore,
				GROUP_CONCAT(CASE WHEN mp.home_team != u.home_team THEN mp.season_player_id END) as opponentIds
			FROM (
				SELECT m.id, m.home_score, m.away_score, own.home_team
				FROM match_player own
				INNER JOIN match m ON m.id = own.match_id
				WHERE own.season_player_id = ${seasonPlayerId} AND own.result = 'W'
				ORDER BY ABS(m.home_score - m.away_score) DESC, m.created_at DESC
				LIMIT 1
			) u
			INNER JOIN match_player mp ON mp.match_id = u.id
			GROUP BY u.id
		`),
	]);

	const win = winRows[0];
	return {
		peakScore: peakRows[0]?.peakScore ?? null,
		longestStreak: streakRows[0]?.length ?? 0,
		biggestWin: win
			? {
					winnerScore: Math.max(win.homeScore, win.awayScore),
					loserScore: Math.min(win.homeScore, win.awayScore),
					opponentSeasonPlayerIds: win.opponentIds?.split(",") ?? [],
				}
			: null,
	};
};
