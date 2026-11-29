import { test as base, expect, type Page } from "@playwright/test";
import { signInWithEmulatedProvider } from "../../../lib/emulated-sign-in";

const API_BASE_URL = process.env.MOBILE_E2E_API_URL ?? "http://localhost:5173";

// Mirrors the web suite fixtures - the same seeded league and users.
export const SEED_USER = {
	email: "seed@example.com",
	name: "Seed User",
};

export const SEED_LEAGUE = {
	name: "Scorebrawl",
	slug: "scorebrawl",
};

export const SEED_SEASON = {
	name: "Season 1",
	slug: "season-1",
};

export const SEED_ONE_VN_SEASON = {
	name: "1-v-N Season",
	slug: "1-v-n-1",
};

/**
 * Set the active league over the API, the way the web fixture does. The Expo
 * export runs on another origin, so its own `organization.setActive` call is
 * rejected as a foreign origin; arranging it here keeps the app's active-league
 * state the same as a real signed-in session.
 */
async function setActiveLeague(page: Page) {
	const response = await page.request.get(`${API_BASE_URL}/api/auth/organization/list`);
	if (!response.ok()) return;
	const organizations = (await response.json()) as { id: string; slug: string }[] | null;
	const organization =
		organizations?.find((entry) => entry.slug === SEED_LEAGUE.slug) ?? organizations?.[0];
	if (!organization) return;

	await page.request.post(`${API_BASE_URL}/api/auth/organization/set-active`, {
		data: { organizationId: organization.id },
		headers: { Origin: new URL(API_BASE_URL).origin },
	});
}

/**
 * Sign in through the emulated Google provider. Password sign-in is gone, so the
 * specs complete the OAuth round trip against the API (cookies live on
 * `localhost`, so they reach the Expo web export on the other port) and then
 * load the app.
 */
export async function signIn(page: Page, email: string = SEED_USER.email) {
	await signInWithEmulatedProvider(page.request, {
		apiBaseURL: API_BASE_URL,
		provider: "google",
		email,
	});
	await setActiveLeague(page);
	await page.goto("/");
	await expect(page.locator('[data-testid^="standing-row-"]').first()).toBeVisible({
		timeout: 30_000,
	});
}

/**
 * The mobile app keeps the season in a search param on the home route, so the
 * dashboard can be opened directly without walking the drawer.
 */
export async function openSeason(page: Page, seasonSlug: string) {
	await page.goto(`/?seasonSlug=${seasonSlug}`);
	await expect(page.locator('[data-testid^="standing-row-"]').first()).toBeVisible({
		timeout: 30_000,
	});
}

export async function getStandingIds(page: Page) {
	const rows = page.locator('[data-testid^="standing-row-"]');
	await expect(rows.first()).toBeVisible({ timeout: 30_000 });

	const ids: string[] = [];
	for (const row of await rows.all()) {
		const testId = await row.getAttribute("data-testid");
		if (testId) ids.push(testId.replace("standing-row-", ""));
	}

	return ids;
}

export async function readStandingScore(page: Page, id: string) {
	const score = await page.getByTestId(`standing-score-${id}`).textContent();
	return Number.parseInt(score ?? "0", 10);
}

export const test = base;
export { expect };
