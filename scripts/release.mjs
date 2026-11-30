import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packages = {
  editor: {
    name: "dotwright-editor",
    manifest: "packages/editor/package.json",
  },
  pixelscript: {
    name: "dotwright-pixelscript",
    manifest: "packages/pixelscript/package.json",
  },
};
const releaseActions = new Set(["patch", "minor", "major", "retry"]);
const versionBumps = new Set(["patch", "minor", "major"]);
const args = process.argv.slice(2);
const packageKey = releaseActions.has(args[0]) ? "editor" : args[0];
const releaseAction = releaseActions.has(args[0]) ? args[0] : args[1];
const selectedPackage = packages[packageKey];

const usage = () => {
  console.error(`
Usage:
  pnpm release patch
  pnpm release minor
  pnpm release major
  pnpm release retry
  pnpm release pixelscript patch

"editor" is the default package. You can also use:
  pnpm release:editor patch
  pnpm release:editor retry
  pnpm release:pixelscript patch
  pnpm release:pixelscript retry

"retry" rebuilds and publishes the current version without bumping it.
`.trim());
};

if (!selectedPackage || !releaseActions.has(releaseAction)) {
  usage();
  process.exit(1);
}

const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const run = (commandArgs) => {
  const result = spawnSync(pnpm, commandArgs, {
    cwd: root,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};

console.log("\nChecking npm authentication...");
const auth = spawnSync(npm, ["whoami"], {
  cwd: root,
  encoding: "utf8",
});
if (auth.status !== 0) {
  console.error(`
Not logged in to npm. No version was changed.

Run:
  npm login
  npm whoami

Then run the release command again.
`.trim());
  process.exit(1);
}
console.log(`Logged in to npm as ${auth.stdout.trim()}.`);

const manifestPath = path.join(root, selectedPackage.manifest);
const currentVersion = JSON.parse(readFileSync(manifestPath, "utf8")).version;

console.log(`\nBuilding ${selectedPackage.name}@${currentVersion}...`);
run(["--filter", selectedPackage.name, "build"]);

if (versionBumps.has(releaseAction)) {
  console.log(`\nBumping the ${releaseAction} version...`);
  run([
    "--filter",
    selectedPackage.name,
    "exec",
    "npm",
    "version",
    releaseAction,
    "--no-git-tag-version",
  ]);
} else {
  console.log(`\nRetrying ${selectedPackage.name}@${currentVersion} without a version bump...`);
}

const nextVersion = JSON.parse(readFileSync(manifestPath, "utf8")).version;
console.log(`\nPublishing ${selectedPackage.name}@${nextVersion}...`);
run([
  "--filter",
  selectedPackage.name,
  "publish",
  "--access",
  "public",
  "--no-git-checks",
]);

console.log(`\nPublished ${selectedPackage.name}@${nextVersion}.`);
