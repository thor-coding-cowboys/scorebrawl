import fs from "node:fs";
import path from "node:path";
import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";
import { unstable_splitSqlQuery } from "wrangler";

const migrationsPath = path.join(__dirname, "./migrations");

function readNestedD1Migrations(dir: string) {
	const names = fs
		.readdirSync(dir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.sort((a, b) => Number(a.split("_")[0]) - Number(b.split("_")[0]));
	return names
		.filter((name) => fs.existsSync(path.join(dir, name, "migration.sql")))
		.map((name) => ({
			name: `${name}/migration.sql`,
			queries: unstable_splitSqlQuery(
				fs.readFileSync(path.join(dir, name, "migration.sql"), "utf8")
			).filter((query) =>
				query.split("\n").some((line) => line.trim() && !line.trim().startsWith("--"))
			),
		}))
		.filter((migration) => migration.queries.length > 0);
}

const migrations = readNestedD1Migrations(migrationsPath);

// Read and modify wrangler config for tests
const wranglerPath = path.join(__dirname, "wrangler.jsonc");
const wranglerContent = fs.readFileSync(wranglerPath, "utf-8");

function stripJsoncComments(input: string): string {
	let result = "";
	let inString = false;
	let inLineComment = false;
	let inBlockComment = false;
	for (let i = 0; i < input.length; i++) {
		const ch = input[i];
		const next = input[i + 1];
		if (inLineComment) {
			if (ch === "\n") {
				inLineComment = false;
				result += ch;
			}
			continue;
		}
		if (inBlockComment) {
			if (ch === "*" && next === "/") {
				inBlockComment = false;
				i++;
			}
			continue;
		}
		if (inString) {
			result += ch;
			if (ch === "\\") {
				result += next ?? "";
				i++;
			} else if (ch === '"') {
				inString = false;
			}
			continue;
		}
		if (ch === '"') {
			inString = true;
			result += ch;
			continue;
		}
		if (ch === "/" && next === "/") {
			inLineComment = true;
			i++;
			continue;
		}
		if (ch === "/" && next === "*") {
			inBlockComment = true;
			i++;
			continue;
		}
		result += ch;
	}
	return result;
}

const wranglerConfig = JSON.parse(stripJsoncComments(wranglerContent));

// Remove assets to avoid requiring frontend build
wranglerConfig.assets = undefined;

// Remove queue consumers to avoid isolated storage conflicts in tests.
// The queue producer binding is still available via the wrangler config,
// but the consumer (which uses internal SQLite) interferes with D1 isolated storage.
if (wranglerConfig.queues) {
	wranglerConfig.queues.consumers = undefined;
}

// Drop the cross-request promise flag for tests. It makes any promise that resolves
// after its originating request throw "Cannot perform I/O on behalf of a different
// request", and the worker test pool reuses one worker across every test file, so a
// single late `waitUntil`/queue callback kills the runner channel and vitest then
// waits forever. Production keeps the flag; tests need the default behaviour.
if (Array.isArray(wranglerConfig.compatibility_flags)) {
	wranglerConfig.compatibility_flags = wranglerConfig.compatibility_flags.filter(
		(flag: string) => flag !== "no_handle_cross_request_promise_resolution"
	);
}

// Write temporary test config
const testConfigPath = path.join(__dirname, ".wrangler.test.json");
fs.writeFileSync(testConfigPath, JSON.stringify(wranglerConfig, null, 2));

export default defineWorkersConfig({
	test: {
		// The endpoint profile is a benchmark, not a correctness test: run it on
		// its own with `bun run test:perf`, never in the PR suite.
		...(process.env.PERF === "1" ? { include: ["test/perf/**/*.perf.ts"] } : {}),
		setupFiles: ["./test/setup/apply-migrations.ts"],
		poolOptions: {
			workers: {
				singleWorker: true,
				wrangler: { configPath: testConfigPath },
				miniflare: {
					bindings: {
						TEST_MIGRATIONS: migrations,
						// Override BETTER_AUTH_URL from .env (https) so better-auth uses
						// plain (non __Secure-) cookies matching the test auth helpers.
						BETTER_AUTH_URL: "http://localhost",
						// Test helpers create sessions directly and sign the cookie with this
						// secret; CI has no .env to supply one.
						BETTER_AUTH_SECRET: "scorebrawl-test-secret-0123456789abcdef",
						// Pin the MCP protected-resource identifier; test requests use
						// synthetic hosts (`http://example.com`) whose origin is not a
						// valid MCP resource URL.
						MCP_RESOURCE_URL: "http://localhost/mcp",
					},
					logLevel: "warn",
				},
			},
		},
	},
	resolve: {
		alias: {
			// Fix for tslib module resolution issue in Cloudflare Workers test environment.
			// @better-auth/passkey introduces tsyringe (via @peculiar/x509) which imports tslib
			// using named imports. In the Workers environment, tslib doesn't resolve correctly
			// to the ES module version, causing "does not provide an export named 'default'" errors.
			// This alias ensures tslib resolves to the ES module file (tslib.es6.mjs).
			tslib: path.resolve(__dirname, "../../node_modules/tslib/tslib.es6.mjs"),
			// The Workers test pool cannot resolve a dynamic `import()` from a Durable
			// Object event handler (see the known issues page). Bind the MCP plugin
			// loader statically for tests; production keeps `import()` in the loader.
			"./auth-mcp-loader": path.resolve(__dirname, "./test/setup/auth-mcp-loader.static.ts"),
		},
	},
});
