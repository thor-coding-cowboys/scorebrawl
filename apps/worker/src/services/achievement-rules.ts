import type { achievementType, matchResult } from "../db/schema/league-schema";

export type AchievementType = (typeof achievementType)[number];

/** One finished game for one player, oldest first, with the goals they conceded. */
export interface PlayerMatchResult {
	matchId: string;
	result: (typeof matchResult)[number];
	goalsConceded: number | null;
}

const streakThresholds: Partial<Record<AchievementType, number>> = {
	"5_win_streak": 5,
	"10_win_streak": 10,
	"15_win_streak": 15,
	"3_win_loss_redemption": 3,
	"5_win_loss_redemption": 5,
	"8_win_loss_redemption": 8,
	"5_clean_sheet_streak": 5,
	"10_clean_sheet_streak": 10,
	"15_clean_sheet_streak": 15,
	"3_goals_5_games": 3,
	"5_goals_5_games": 5,
	"8_goals_5_games": 8,
};

const WIN_STREAKS: AchievementType[] = ["5_win_streak", "10_win_streak", "15_win_streak"];
const CLEAN_SHEET_STREAKS: AchievementType[] = [
	"5_clean_sheet_streak",
	"10_clean_sheet_streak",
	"15_clean_sheet_streak",
];
const REDEMPTIONS: AchievementType[] = [
	"3_win_loss_redemption",
	"5_win_loss_redemption",
	"8_win_loss_redemption",
];

/** Every achievement a player has just earned from their match history. */
export function earnedAchievements(
	matches: PlayerMatchResult[],
	lastFiveGoals: number[]
): AchievementType[] {
	const earned: AchievementType[] = [];

	checkRedemptionAchievements(earned, matches);
	checkGoalsScoredStreak(earned, lastFiveGoals);

	let winStreak = 0;
	let cleanSheetStreak = 0;
	for (const match of matches) {
		winStreak = match.result === "W" ? winStreak + 1 : 0;
		checkStreakAchievement(earned, winStreak, WIN_STREAKS);

		if (match.goalsConceded === 0) {
			cleanSheetStreak++;
			checkStreakAchievement(earned, cleanSheetStreak, CLEAN_SHEET_STREAKS);
		} else {
			cleanSheetStreak = 0;
		}
	}

	return earned;
}

function checkGoalsScoredStreak(earned: AchievementType[], lastFiveGoals: number[]) {
	if (lastFiveGoals.length < 5) return;

	if (lastFiveGoals.every((n) => n >= 8)) {
		earned.push("8_goals_5_games", "5_goals_5_games", "3_goals_5_games");
	} else if (lastFiveGoals.every((n) => n >= 5)) {
		earned.push("5_goals_5_games", "3_goals_5_games");
	} else if (lastFiveGoals.every((n) => n >= 3)) {
		earned.push("3_goals_5_games");
	}
}

function checkStreakAchievement(
	earned: AchievementType[],
	currentStreak: number,
	streakAchievements: AchievementType[]
) {
	for (const achievement of streakAchievements) {
		if (currentStreak === streakThresholds[achievement] && !earned.includes(achievement)) {
			earned.push(achievement);
		}
	}
}

function checkRedemptionAchievements(earned: AchievementType[], matches: { result: string }[]) {
	const resultString = matches.map((match) => match.result).join("");

	for (const achievement of REDEMPTIONS) {
		const count = streakThresholds[achievement];
		if (!count) continue;
		// Pattern: N consecutive losses followed by N consecutive wins
		const pattern = "L".repeat(count) + "W".repeat(count);
		if (resultString.includes(pattern)) {
			earned.push(achievement);
		}
	}
}
