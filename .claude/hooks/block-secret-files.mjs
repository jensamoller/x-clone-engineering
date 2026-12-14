#!/usr/bin/env node
// PreToolUse hook: stops Claude from reading secret env files (.env, .env.local,
// .env.production, …) while leaving the safe template (.env.example) readable.
//
// Claude Code sends the pending tool call as JSON on stdin. To block it, this script
// prints a "deny" decision with a reason on stdout; printing nothing lets the call
// continue through the normal permission flow.
//
// Plain Node, no dependencies, no shell: runs the same on macOS, Linux and Windows.

import { readFileSync } from "node:fs";

// Env files that hold no secrets and may be read.
const ALLOWED = new Set([".env.example"]);

// ".env" on its own or followed by a non-name character: .env, .env.local,
// .env.production, and shell globs such as .env* — but not .envrc or .environment.
const SECRET_NAME = /^\.env(?![a-z0-9_-])/;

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

/** The file name at the end of a path, whichever separator the OS uses. */
function fileName(path) {
  return path.replace(/\\/g, "/").split("/").pop().toLowerCase();
}

function isSecret(path) {
  const name = fileName(path);
  return SECRET_NAME.test(name) && !ALLOWED.has(name);
}

let call;
try {
  call = JSON.parse(readFileSync(0, "utf8"));
} catch {
  // Fail closed: if the call can't be inspected, it can't be shown to be safe.
  deny("block-secret-files hook could not parse its input, so the call was blocked.");
}

const input = call.tool_input ?? {};
const candidates = [];

// Read: file_path. Grep: path (file or directory) and glob (file filter).
for (const key of ["file_path", "path", "glob"]) {
  if (typeof input[key] === "string") candidates.push(input[key]);
}

// Bash / PowerShell: check every word of the command, split on whitespace, quotes
// and shell punctuation, so `cat ./.env`, `source "app/.env.local"` and
// `--env-file=.env.production` are all caught.
if (typeof input.command === "string") {
  candidates.push(...input.command.split(/[\s"'`=<>|;&(){},]+/).filter(Boolean));
}

const hit = candidates.find(isSecret);
if (hit) {
  deny(
    `Blocked: "${fileName(hit)}" is a secret env file and must not be read ` +
      `(matched "${hit}" in the ${call.tool_name} call). ` +
      `Read .env.example for the variable names instead, or ask the user for a specific value.`,
  );
}
