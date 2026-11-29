import { describe, expect, it } from "vitest";
import { type PlayerMatchResult, earnedAchievements } from "../../src/services/achievement-rules";

function game(index: number, result: string, goalsConceded: number | null): PlayerMatchResult {
	return { matchId: `m${index}`, result, goalsConceded };
}

function games(results: string, goalsConceded: Array<number | null>): PlayerMatchResult[] {
	return [...results].map((result, index) => game(index, result, goalsConceded[index]!));
}

describe("earnedAchievements", () => {
	it("no matches", () => {
		expect(earnedAchievements([], [])).toEqual([]);
	});

	it("four wins", () => {
		expect(earnedAchievements(games("WWWW", [1, 1, 1, 1]), [2, 2, 2, 2])).toEqual([]);
	});

	it("five wins in a row", () => {
		expect(earnedAchievements(games("WWWWW", [1, 1, 1, 1, 1]), [2, 2, 2, 2, 2])).toEqual([
			"5_win_streak",
		]);
	});

	it("ten wins in a row", () => {
		const matches = games("WWWWWWWWWW", Array(10).fill(1));

		expect(earnedAchievements(matches, [2, 2, 2, 2, 2])).toEqual(["5_win_streak", "10_win_streak"]);
	});

	it("fifteen wins in a row", () => {
		const matches = games("W".repeat(15), Array(15).fill(1));

		expect(earnedAchievements(matches, [2, 2, 2, 2, 2])).toEqual([
			"5_win_streak",
			"10_win_streak",
			"15_win_streak",
		]);
	});

	it("a loss between two win runs", () => {
		expect(earnedAchievements(games("WWWLWWW", [1, 1, 1, 1, 1, 1, 1]), [2, 2, 2, 2, 2])).toEqual(
			[]
		);
	});

	it("a draw between two win runs", () => {
		expect(earnedAchievements(games("WWWDWWW", [1, 1, 1, 1, 1, 1, 1]), [2, 2, 2, 2, 2])).toEqual(
			[]
		);
	});

	it("five clean sheets", () => {
		expect(earnedAchievements(games("WWWWW", [0, 0, 0, 0, 0]), [2, 2, 2, 2, 2])).toEqual([
			"5_win_streak",
			"5_clean_sheet_streak",
		]);
	});

	it("a goal conceded between clean sheets", () => {
		expect(earnedAchievements(games("WWWWWWW", [0, 0, 0, 1, 0, 0, 0]), [2, 2, 2, 2, 2])).toEqual([
			"5_win_streak",
		]);
	});

	it("five games with three goals", () => {
		expect(earnedAchievements(games("WWWWW", [1, 1, 1, 1, 1]), [3, 3, 3, 3, 3])).toEqual([
			"3_goals_5_games",
			"5_win_streak",
		]);
	});

	it("five games with five goals", () => {
		expect(earnedAchievements(games("WWWWW", [1, 1, 1, 1, 1]), [5, 5, 5, 5, 5])).toEqual([
			"5_goals_5_games",
			"3_goals_5_games",
			"5_win_streak",
		]);
	});

	it("five games with eight goals", () => {
		expect(earnedAchievements(games("WWWWW", [1, 1, 1, 1, 1]), [8, 8, 8, 8, 8])).toEqual([
			"8_goals_5_games",
			"5_goals_5_games",
			"3_goals_5_games",
			"5_win_streak",
		]);
	});

	it("only four games scored", () => {
		expect(earnedAchievements(games("WWWW", [1, 1, 1, 1]), [8, 8, 8, 8])).toEqual([]);
	});

	it("one of the last five games below three goals", () => {
		expect(earnedAchievements(games("WWWWW", [1, 1, 1, 1, 1]), [3, 3, 2, 3, 3])).toEqual([
			"5_win_streak",
		]);
	});

	it("three losses then three wins", () => {
		expect(earnedAchievements(games("LLLWWW", [1, 1, 1, 1, 1, 1]), [1, 1, 1, 2, 2, 2])).toEqual([
			"3_win_loss_redemption",
		]);
	});

	it("five losses then five wins", () => {
		expect(earnedAchievements(games("LLLLLWWWWW", Array(10).fill(1)), [1, 1, 1, 1, 1])).toEqual([
			"3_win_loss_redemption",
			"5_win_loss_redemption",
			"5_win_streak",
		]);
	});

	it("eight losses then eight wins", () => {
		expect(
			earnedAchievements(
				games(`${"L".repeat(8)}${"W".repeat(8)}`, Array(16).fill(1)),
				[1, 1, 1, 1, 1]
			)
		).toEqual([
			"3_win_loss_redemption",
			"5_win_loss_redemption",
			"8_win_loss_redemption",
			"5_win_streak",
		]);
	});

	it("four losses then four wins", () => {
		expect(earnedAchievements(games("LLLLWWWW", Array(8).fill(1)), [1, 1, 1, 1, 1])).toEqual([
			"3_win_loss_redemption",
		]);
	});

	it("redemption broken by a draw", () => {
		expect(earnedAchievements(games("LLLDWWW", [1, 1, 1, 1, 1, 1, 1]), [1, 1, 1, 1, 1])).toEqual(
			[]
		);
	});

	it("one win short of a redemption", () => {
		expect(earnedAchievements(games("LLLWW", [1, 1, 1, 1, 1]), [1, 1, 1, 1, 1])).toEqual([]);
	});

	it("a clean sheet with unknown goals conceded", () => {
		expect(
			earnedAchievements(games("WWWWW", [null, null, null, null, null]), [2, 2, 2, 2, 2])
		).toEqual(["5_win_streak"]);
	});
});
