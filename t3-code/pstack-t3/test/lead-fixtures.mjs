// What lead.test.mjs and lead-hook.test.mjs share: a temporary home, plan texts, and ready-made jobs. It registers no tests.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Everything below runs with a temporary home, so the real registry, settings and task log are never touched.
export const HOME = mkdtempSync(join(tmpdir(), "pstack-lead-home-"));
Object.assign(process.env, {
  HOME,
  PSTACK_TASK_LOG: join(HOME, "task-log.jsonl"),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.invalid",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.invalid",
});
for (const name of ["T3CODE_THREAD_ID", "CLAUDE_CODE_SESSION_ID", "CODEX_THREAD_ID", "CLAUDE_CONFIG_DIR"]) delete process.env[name];

export const tool = (name) => fileURLToPath(new URL(`../adapter/tools/${name}`, import.meta.url));
export const run = (name, args, env = {}) => spawnSync(process.execPath, [tool(name), ...args], { encoding: "utf8", env: { ...process.env, ...env } });
export const say = (result) => `${result.stdout}${result.stderr}`;
export const passes = (result) => assert.equal(result.status, 0, say(result)) ?? result.stdout;
export const refuses = (result, why) => {
  assert.equal(result.status, 1, say(result));
  assert.match(result.stdout, why);
};
export const put = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
};
export const taskLog = () => (existsSync(process.env.PSTACK_TASK_LOG) ? readFileSync(process.env.PSTACK_TASK_LOG, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []);

export const FILLER = "The importer reads one row at a time, keeps the row number for messages, and writes nothing until every row has passed. ".repeat(14);
export const FULL_PLAN = `# Plan

### Part 1: Import
Goal: a user can import a file.
Files: \`src/a.ts\`
- **Needs:** nothing
Detail, the reader: rows are read one at a time, see src/a.ts:2.
Check: \`npm test\` passes with 3 new tests.
Risk: normal.

### Part 2: Export
Goal: a user can export a file.
Files: \`src/b.ts\`
Needs: Part 1
Detail:
- quotes are doubled
Check, by hand:
\`\`\`
npm run export
\`\`\`
prints 3 rows.
Risk: normal.
`;
export const OUTLINE = `# Plan

### Part 1: Import
Goal: a user can import a file, as src/a.ts:1 does today.
Files: src/a.ts

### Part 2: Export
Goal: a user can export a file.
Detail: <to be written>
Check: run the tests
`;
export const SEAT_PLAN = `# My plan\n\n## Part A. Import\n${FILLER}See src/a.ts:1.\n\n**Check**: npm test passes.\n\n## Part B. Export\nShort.\n`;
export const MILESTONE = { Result: "a user can import a file", Contents: "the importer", Needs: "none", Owns: "src/one/**, test/one.test.ts", Contracts: "none", "Files today": "none", Rules: "none", "Decide first": "none", "Risk and effort": "normal: medium", Demo: "open it and see three rows", Check: "npm test gives 0 failures", "Out of scope": "export" };
export const milestoneText = (number, changes = {}) => `# ${number} import-${number}\n\n${Object.entries({ ...MILESTONE, ...changes }).map(([label, value]) => `${label}: ${value}`).join("\n")}\n\n## Result\n<The lead fills this in at the merge.>\n`;
export const CHECKER = "Task: task-1\nModel: gemini-4-neon\nFamily: Gemini\n\nFAITHFUL\n";

// A project with two lines in src/a.ts and a plan folder that a complete discussion left behind.
export function job({ thread = `thread-${Math.random()}`, lead = "claude", seat = "claude", start = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "pstack-lead-job-"));
  const project = join(root, "project");
  const folder = join(root, "plan");
  put(join(project, "src/a.ts"), "one\ntwo\n");
  mkdirSync(folder);
  const env = { T3CODE_THREAD_ID: thread, CLAUDE_CODE_SESSION_ID: "session-1", CODEX_THREAD_ID: "codex-1" };
  const self = {
    root, project, folder, thread, env,
    lead: (...args) => run("lead.mjs", args, env),
    startArgs: ["start", folder, "--project", project, "--seat", seat, "--lead", lead],
    job: () => JSON.parse(readFileSync(join(folder, "job.json"), "utf8")),
    setJob: (change) => {
      const content = self.job();
      change(content);
      writeFileSync(join(folder, "job.json"), JSON.stringify(content));
    },
    log: () => (existsSync(join(folder, "log.md")) ? readFileSync(join(folder, "log.md"), "utf8") : ""),
  };
  if (start) passes(self.lead(...self.startArgs));
  return self;
}

export function discussion(dir, { milestones = { "01": {} }, seats = ["claude", "neon"] } = {}) {
  put(join(dir, "brief.md"), "# Brief\n\n## Research\nnone: this is a small follow-up to code that the lead has already read in full\n");
  for (const seat of seats) {
    put(join(dir, `plan-${seat}.md`), seat === "claude" ? FULL_PLAN : SEAT_PLAN);
    put(join(dir, `round-1-comments-${seat}.md`), "SATISFIED\n");
  }
  put(join(dir, "check-1.md"), CHECKER);
  put(join(dir, "plan.md"), "# Combined plan\n\nIt builds on src/a.ts:1-2.\n");
  for (const [number, changes] of Object.entries(milestones)) put(join(dir, `milestones/${number}-import.md`), milestoneText(number, changes));
  return dir;
}

// A job whose milestones are approved, with a working branch in a Git checkout.
export function building(milestones = { "01": {} }, check = "true") {
  const j = job();
  discussion(j.folder, { milestones });
  passes(j.lead("discuss", j.folder, "--seats", "claude,neon"));
  passes(j.lead("approve", "--discussion", j.folder, "--words", "yes, go"));
  const git = (...args) => execFileSync("git", ["-C", j.project, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", "work");
  const commit = (files) => {
    for (const [path, text] of Object.entries(files)) put(join(j.project, path), text);
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", "step");
    return git("rev-parse", "HEAD");
  };
  const base = commit({});
  passes(j.lead("branch", "--name", "work", "--checkout", j.project, "--check", check));
  const build = (branch, files, from = "work") => {
    git("checkout", "-q", "-b", branch, from);
    const head = commit(files);
    git("checkout", "-q", "work");
    return head;
  };
  const merge = (number, head, ...more) => {
    const given = { "--head": head, "--review": "task-2", "--reviewer": "neon", "--reviewed": head, "--issues": "0", "--rounds": "0", "--demo": "opened it and saw three rows" };
    for (let i = 0; i < more.length; i += 2) given[more[i]] = more[i + 1];
    return j.lead("merge", number, ...Object.entries(given).flatMap(([option, value]) => (value === true ? [option] : [option, value])));
  };
  const launched = (number) => passes(j.lead("launched", number, "--model", "claudeAgent/opus", "--effort", "medium"));
  return { ...j, git, commit, base, build, merge, launched, tip: () => git("rev-parse", "work") };
}
