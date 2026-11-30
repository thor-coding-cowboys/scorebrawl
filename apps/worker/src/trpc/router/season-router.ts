import type { TRPCRouterRecord } from "@trpc/server";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { createOptionalIdSchema } from "@coding-cowboys/scorebrawl-util/id-util";
import * as seasonRepository from "../../repositories/season-repository";
import * as playerRepository from "../../repositories/player-repository";
import * as achievementRepository from "../../repositories/achievement-repository";
import * as sessionActions from "../../services/session/session-actions";
import { getSeasonSummary } from "../../services/season-summary";
import { withTransaction } from "../../db";
import { seasonProcedure, leagueEditorProcedure, leagueProcedure } from "../trpc";

const validateStartBeforeEnd = ({ startDate, endDate }: { startDate?: Date; endDate?: Date }) => {
	if (endDate && startDate && startDate > endDate) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "End date must be after start date",
		});
	}
};

// Schema for optional season ID validation
const seasonIdSchema = createOptionalIdSchema("season");

export const seasonRouter = {
	getBySlug: seasonProcedure.query(({ ctx }) => ({
		id: ctx.season.id,
		slug: ctx.season.slug,
		name: ctx.season.name,
		initialScore: ctx.season.initialScore,
		scoreType: ctx.season.scoreType,
		kFactor: ctx.season.kFactor,
		startDate: ctx.season.startDate,
		endDate: ctx.season.endDate,
		rounds: ctx.season.rounds,
		closed: ctx.season.closed,
		archived: ctx.season.archived,
	})),

	getCountInfo: seasonProcedure.query(async ({ ctx }) => {
		return seasonRepository.getCountInfoById({
			db: ctx.db,
			seasonId: ctx.season.id,
		});
	}),

	findActive: leagueProcedure.query(async ({ ctx }) => {
		return seasonRepository.findActive({
			db: ctx.db,
			leagueId: ctx.organizationId,
		});
	}),

	findAllActive: leagueProcedure.query(async ({ ctx }) => {
		return seasonRepository.findAllActive({
			db: ctx.db,
			leagueId: ctx.organizationId,
		});
	}),

	getAll: leagueProcedure.query(async ({ ctx }) => {
		return seasonRepository.getAll({
			db: ctx.db,
			leagueId: ctx.organizationId,
		});
	}),

	checkSlugAvailability: leagueProcedure
		.input(z.object({ slug: z.string() }))
		.query(async ({ ctx, input }) => {
			try {
				await seasonRepository.getBySlug({
					db: ctx.db,
					seasonSlug: input.slug,
					leagueId: ctx.organizationId,
				});
				return { available: false };
			} catch {
				return { available: true };
			}
		}),

	getSummary: seasonProcedure.query(({ ctx }) =>
		getSeasonSummary({ db: ctx.db, season: ctx.season })
	),

	getFixtures: seasonProcedure.query(async ({ ctx }) => {
		return seasonRepository.findFixtures({
			db: ctx.db,
			seasonId: ctx.season.id,
		});
	}),

	create: leagueEditorProcedure
		.input(
			z.object({
				id: seasonIdSchema,
				name: z.string().min(1).max(100),
				slug: z
					.string()
					.min(1)
					.max(100)
					.regex(/^[a-z0-9-]+$/, "Slug must only contain lowercase letters, numbers, and hyphens")
					.optional(),
				initialScore: z.number().int(),
				scoreType: z.enum(["elo", "3-1-0", "1-v-n-elo"]),
				kFactor: z.number().int(),
				startDate: z.date(),
				endDate: z.date().optional(),
				rounds: z.number().int().optional(),
			})
		)
		.mutation(async ({ ctx, input }) => {
			validateStartBeforeEnd(input);

			if (input.scoreType === "1-v-n-elo" && input.rounds) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "1-v-n-elo seasons do not use rounds",
				});
			}

			// If an ID is provided, verify it doesn't already exist
			if (input.id) {
				try {
					await seasonRepository.getById({
						db: ctx.db,
						seasonId: input.id,
					});
					// If we get here, the season exists
					throw new TRPCError({
						code: "CONFLICT",
						message: "A season with this ID already exists",
					});
				} catch (error) {
					// If it's our conflict error, rethrow it
					if (error instanceof TRPCError) throw error;
					// Otherwise, the season doesn't exist (expected), continue
				}
			}

			// Check if at least 2 players exist
			const players = await playerRepository.getAll({
				db: ctx.db,
				leagueId: ctx.organizationId,
			});

			if (players.length < 2) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "League must have at least 2 players to create a season",
				});
			}

			return seasonRepository.create({
				db: ctx.db,
				id: input.id,
				...input,
				leagueId: ctx.organizationId,
				userId: ctx.authentication.user.id,
			});
		}),

	edit: leagueEditorProcedure
		.input(
			z.object({
				seasonSlug: z.string(),
				name: z.string().min(1).max(100).optional(),
				slug: z
					.string()
					.min(1)
					.max(100)
					.regex(/^[a-z0-9-]+$/, "Slug must only contain lowercase letters, numbers, and hyphens")
					.optional(),
				startDate: z.date().optional(),
				endDate: z.date().optional(),
				scoreType: z.enum(["elo", "3-1-0", "1-v-n-elo"]).optional(),
				initialScore: z.number().int().optional(),
				kFactor: z.number().int().optional(),
				rounds: z.number().int().min(1).optional(),
			})
		)
		.mutation(async ({ ctx, input }) => {
			validateStartBeforeEnd(input);

			const current = await seasonRepository.getBySlug({
				db: ctx.db,
				seasonSlug: input.seasonSlug,
				leagueId: ctx.organizationId,
			});

			const {
				seasonSlug: _seasonSlug,
				scoreType,
				initialScore,
				kFactor,
				rounds,
				...details
			} = input;
			const changesScoring = [scoreType, initialScore, kFactor, rounds].some(
				(f) => f !== undefined
			);

			if (!changesScoring) {
				return seasonRepository.update({
					db: ctx.db,
					userId: ctx.authentication.user.id,
					seasonId: current.id,
					...details,
				});
			}

			const { matchCount } = await seasonRepository.getCountInfoById({
				db: ctx.db,
				seasonId: current.id,
			});

			if (matchCount > 0) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Can only update name, slug, and dates of a season with registered matches",
				});
			}

			const nextScoreType = scoreType ?? current.scoreType;
			const isPoints = nextScoreType === "3-1-0";

			if (nextScoreType === "1-v-n-elo" && rounds) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "1-v-n-elo seasons do not use rounds",
				});
			}

			const eloDefaults = current.scoreType === "3-1-0" ? undefined : current;
			const nextInitialScore = isPoints ? 0 : (initialScore ?? eloDefaults?.initialScore);
			const nextKFactor = isPoints ? -1 : (kFactor ?? eloDefaults?.kFactor);

			if (nextInitialScore === undefined || nextKFactor === undefined) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Initial score and K-factor are required for ELO seasons",
				});
			}

			return withTransaction(ctx.db, async (tx) => {
				const updated = await seasonRepository.update({
					db: tx,
					userId: ctx.authentication.user.id,
					seasonId: current.id,
					...details,
					scoreType: nextScoreType,
					initialScore: nextInitialScore,
					kFactor: nextKFactor,
					rounds: isPoints ? (rounds ?? current.rounds) : null,
				});
				await seasonRepository.resetSeasonPlayerScores({
					db: tx,
					seasonId: current.id,
					score: nextInitialScore,
				});
				await seasonRepository.rebuildFixturesForUnplayedSeasons({
					db: tx,
					seasonIds: [current.id],
				});
				return updated;
			});
		}),

	updateClosedStatus: leagueEditorProcedure
		.input(
			z.object({
				seasonSlug: z.string(),
				closed: z.boolean(),
			})
		)
		.mutation(async ({ ctx, input }) => {
			const comp = await seasonRepository.getBySlug({
				db: ctx.db,
				seasonSlug: input.seasonSlug,
				leagueId: ctx.organizationId,
			});

			const updated = await seasonRepository.updateClosedStatus({
				db: ctx.db,
				seasonId: comp.id,
				userId: ctx.authentication.user.id,
				closed: input.closed,
			});

			if (input.closed) {
				await sessionActions.endActiveSessionsForSeason(sessionActions.toActionContext(ctx), {
					seasonId: comp.id,
					seasonSlug: comp.slug,
				});
				await achievementRepository.awardSeasonWinner({
					db: ctx.db,
					seasonId: comp.id,
				});
			}

			return updated;
		}),
} satisfies TRPCRouterRecord;
