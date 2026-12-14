#!/usr/bin/env node
// PreToolUse hook: stops Claude from hand-editing lockfiles (pnpm-lock.yaml, …) and
// generated files (routeTree.gen.ts, …). Both are written by tools, so a manual edit
// is either overwritten on the next run or leaves the file out of step with its source.
//
// Claude Code sends the pending tool call as JSON on stdin. To block it, this script
// prints a "deny" decision with a reason on stdout; printing nothing lets the call
// continue through the normal permission flow.
//
// Plain Node, no dependencies, no shell: runs the same on macOS, Linux and Windows.

import { readFileSync } from "node:fs";

// Lockfiles, by exact file name (lower case).
const LOCKFILES = new Set([
  "pnpm-lock.yaml",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
]);

// Generated files: a ".gen." segment in the name, such as routeTree.gen.ts.
const GENERATED_NAME = /\.gen\.[a-z0-9]+$/;

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: reason,
      },
    }),
  );
  process.exit(0);
}

let call;
try {
  call = JSON.parse(readFileSync(0, "utf8"));
} catch {
  // Fail closed: if the call can't be inspected, it can't be shown to be safe.
  deny("block-generated-files hook could not parse its input, so the edit was blocked.");
}

// Edit and Write send file_path; NotebookEdit sends notebook_path.
const input = call.tool_input ?? {};
const path = [input.file_path, input.notebook_path].find((p) => typeof p === "string");

if (path) {
  // The file name at the end of the path, whichever separator the OS uses.
  const name = path.replace(/\\/g, "/").split("/").pop();
  const lower = name.toLowerCase();

  if (LOCKFILES.has(lower)) {
    deny(
      `Blocked: "${name}" is a lockfile, written by the package manager and never edited by hand. ` +
        `Change package.json and run the package manager (here: pnpm install / pnpm add) so it rewrites the lockfile.`,
    );
  }

  if (GENERATED_NAME.test(lower)) {
    deny(
      `Blocked: "${name}" is a generated file, so a manual edit would be overwritten the next time it is generated. ` +
        `Change its source instead (routeTree.gen.ts regenerates from src/routes/ on pnpm dev / pnpm build).`,
    );
  }
}
