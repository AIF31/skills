#!/usr/bin/env node
// Lists files a worker changed outside the paths its task allowed.
// --end-state compares only the two commits, for work that merged another branch on request.
// Exit 0: all inside. Exit 1: outside edits. Exit 2: the check could not run.

import { execFileSync } from "node:child_process";
import { insideGlobs } from "./lead-lib.mjs";

const USAGE = "usage: scope-check.mjs --base <commit> --head <commit> (--allow <glob>... | --read-only) [--worktree <dir>] [--repo <dir>] [--end-state]";

function parse(argv) {
  const options = { allow: [], repo: ".", readOnly: false, endState: false };
  for (let i = 0; i < argv.length; i++) {
    const value = argv[i + 1];
    if (argv[i] === "--read-only") options.readOnly = true;
    else if (argv[i] === "--end-state") options.endState = true;
    else if (["--base", "--head", "--repo", "--worktree", "--allow"].includes(argv[i]) && value && !value.startsWith("--")) {
      if (argv[i] === "--allow") options.allow.push(value);
      else options[argv[i].slice(2)] = value;
      i++;
    } else throw new Error(`cannot read argument ${argv[i]}\n${USAGE}`);
  }
  if (!options.base || !options.head) throw new Error(USAGE);
  if (options.readOnly === options.allow.length > 0) throw new Error(`pass either --allow or --read-only\n${USAGE}`);
  return options;
}

try {
  const { base, head, allow, repo, worktree, readOnly, endState } = parse(process.argv.slice(2));
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
  const commit = (ref) => git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`).trim();
  const [from, to] = [commit(base), commit(head)];
  try {
    git("merge-base", "--is-ancestor", from, to);
  } catch {
    throw new Error(`${base} is not an ancestor of ${head}, so this diff is not only the worker's work`);
  }
  // Every commit, not only the end state: a file added and removed again still counts as touched.
  const listing = endState ? ["diff", from, to] : ["log", "--format=", "-m", `${from}..${to}`];
  const touched = new Set(git(listing[0], "-z", "--name-only", "--no-renames", ...listing.slice(1)).split("\0").map((path) => path.trim()).filter(Boolean));
  if (worktree) {
    const status = execFileSync("git", ["-C", worktree, "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
    for (const line of status.split("\0")) if (line) touched.add(line.slice(3));
  }
  const outside = [...touched].filter((path) => readOnly || !insideGlobs(path, allow)).sort();
  if (outside.length > 0) {
    console.log(`OUTSIDE: ${outside.length} of ${touched.size} changed files were not assigned`);
    for (const path of outside) console.log(path);
    process.exitCode = 1;
  } else console.log(`OK: ${touched.size} changed files, all assigned`);
} catch (error) {
  console.error(`error: ${String(error.stderr || error.message).trim()}`);
  process.exitCode = 2;
}
