#!/usr/bin/env node
// Lists files a worker changed outside the paths its task allowed.
// Exit 0: all inside. Exit 1: outside edits. Exit 2: the check could not run.

import { execFileSync } from "node:child_process";

const USAGE = "usage: scope-check.mjs --base <commit> --head <commit> (--allow <glob>... | --read-only) [--worktree <dir>] [--repo <dir>]";

function globToRegExp(glob) {
  const pattern = glob.replace(/^\.\//, "").replace(/\/$/, "/**");
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const rest = pattern.slice(i);
    if (rest.startsWith("**/")) (out += "(?:.*/)?"), (i += 2);
    else if (rest.startsWith("**")) (out += ".*"), (i += 1);
    else if (pattern[i] === "*") out += "[^/]*";
    else if (pattern[i] === "?") out += "[^/]";
    else out += pattern[i].replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

function parse(argv) {
  const options = { allow: [], repo: ".", readOnly: false };
  for (let i = 0; i < argv.length; i++) {
    const value = argv[i + 1];
    if (argv[i] === "--read-only") options.readOnly = true;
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
  const { base, head, allow, repo, worktree, readOnly } = parse(process.argv.slice(2));
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
  const commit = (ref) => git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`).trim();
  const [from, to] = [commit(base), commit(head)];
  try {
    git("merge-base", "--is-ancestor", from, to);
  } catch {
    throw new Error(`${base} is not an ancestor of ${head}, so this diff is not only the worker's work`);
  }
  // Every commit, not only the end state: a file added and removed again still counts as touched.
  const touched = new Set(git("log", "-z", "--format=", "--name-only", "--no-renames", "-m", `${from}..${to}`).split("\0").map((path) => path.trim()).filter(Boolean));
  if (worktree) {
    const status = execFileSync("git", ["-C", worktree, "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
    for (const line of status.split("\0")) if (line) touched.add(line.slice(3));
  }
  const rules = allow.map(globToRegExp);
  const outside = [...touched].filter((path) => readOnly || !rules.some((rule) => rule.test(path))).sort();
  if (outside.length > 0) {
    console.log(`OUTSIDE: ${outside.length} of ${touched.size} changed files were not assigned`);
    for (const path of outside) console.log(path);
    process.exitCode = 1;
  } else console.log(`OK: ${touched.size} changed files, all assigned`);
} catch (error) {
  console.error(`error: ${String(error.stderr || error.message).trim()}`);
  process.exitCode = 2;
}
