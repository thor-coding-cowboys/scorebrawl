import { spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Run the worker suite in fresh, balanced shards.
 *
 * `singleWorker: true` shares one workerd across a shard so the app is imported
 * once, but its isolated-storage state grows with every test: after a few
 * hundred tests each one costs roughly ten times what it did at the start. A
 * shard gets a new worker, and files are dealt largest-first so no shard ends
 * up with all the big suites.
 *
 * The endpoint profile is excluded: it is a benchmark, run with `test:perf`.
 */
const SHARDS = 8;

function run(args: string[]) {
	const result = spawnSync("bunx", args, { stdio: "inherit" });
	if (result.error) console.error(result.error);
	if (result.status !== 0) process.exit(result.status ?? 1);
}

function testFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return testFiles(path);
		const isTest = entry.name.endsWith(".spec.ts") || entry.name.endsWith(".test.ts");
		return isTest ? [path] : [];
	});
}

const extraArgs = process.argv.slice(2);
if (extraArgs.some((arg) => !arg.startsWith("-"))) {
	run(["vitest", "run", ...extraArgs]);
	process.exit(0);
}

const files = testFiles(join(import.meta.dir, "../test")).sort(
	(a, b) => statSync(b).size - statSync(a).size
);

const shards: string[][] = Array.from({ length: SHARDS }, () => []);
const bytesPerShard = new Array<number>(SHARDS).fill(0);
for (const file of files) {
	const shard = bytesPerShard.indexOf(Math.min(...bytesPerShard));
	shards[shard]!.push(relative(process.cwd(), file));
	bytesPerShard[shard]! += statSync(file).size;
}

for (const shard of shards) {
	run(["vitest", "run", ...shard, ...extraArgs]);
}
