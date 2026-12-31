import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as lib from "../adapter/tools/lead-lib.mjs";

// Everything below runs with a temporary home, so the real registry, settings and task log are never touched.
const HOME = mkdtempSync(join(tmpdir(), "pstack-lead-home-"));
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

const tool = (name) => fileURLToPath(new URL(`../adapter/tools/${name}`, import.meta.url));
const run = (name, args, env = {}) => spawnSync(process.execPath, [tool(name), ...args], { encoding: "utf8", env: { ...process.env, ...env } });
const say = (result) => `${result.stdout}${result.stderr}`;
const passes = (result) => assert.equal(result.status, 0, say(result)) ?? result.stdout;
const refuses = (result, why) => {
  assert.equal(result.status, 1, say(result));
  assert.match(result.stdout, why);
};
const put = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
};
const taskLog = () => (existsSync(process.env.PSTACK_TASK_LOG) ? readFileSync(process.env.PSTACK_TASK_LOG, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []);

const FILLER = "The importer reads one row at a time, keeps the row number for messages, and writes nothing until every row has passed. ".repeat(14);
const FULL_PLAN = `# Plan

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
const OUTLINE = `# Plan

### Part 1: Import
Goal: a user can import a file, as src/a.ts:1 does today.
Files: src/a.ts

### Part 2: Export
Goal: a user can export a file.
Detail: <to be written>
Check: run the tests
`;
const SEAT_PLAN = `# My plan\n\n## Part A. Import\n${FILLER}See src/a.ts:1.\n\n**Check**: npm test passes.\n\n## Part B. Export\nShort.\n`;
const MILESTONE = { Result: "a user can import a file", Contents: "the importer", Needs: "none", Owns: "src/one/**, test/one.test.ts", Contracts: "none", "Files today": "none", Rules: "none", "Decide first": "none", "Risk and effort": "normal: medium", Demo: "open it and see three rows", Check: "npm test gives 0 failures", "Out of scope": "export" };
const milestoneText = (number, changes = {}) => `# ${number} import-${number}\n\n${Object.entries({ ...MILESTONE, ...changes }).map(([label, value]) => `${label}: ${value}`).join("\n")}\n\n## Result\n<The lead fills this in at the merge.>\n`;
const CHECKER = "Task: task-1\nModel: gemini-4-neon\nFamily: Gemini\n\nFAITHFUL\n";

// A project with two lines in src/a.ts and a plan folder that a complete discussion left behind.
function job({ thread = `thread-${Math.random()}`, lead = "claude", seat = "claude", start = true } = {}) {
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

function discussion(dir, { milestones = { "01": {} }, seats = ["claude", "neon"] } = {}) {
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
function building(milestones = { "01": {} }, check = "true") {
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

// ---- check ----

test("check accepts a full plan and names each missing line of an outline", () => {
  const { project, folder } = job({ start: false });
  const good = run("lead.mjs", ["check", put(join(folder, "plan-claude.md"), FULL_PLAN), "--project", project, "--own", "claude"]);
  assert.match(passes(good), /\| claude \| \d+ \| 2 \| 2 \| 1 \| 0 \|/);
  const bad = run("lead.mjs", ["check", put(join(folder, "plan-claude.md"), OUTLINE), "--project", project, "--own", "claude"]);
  refuses(bad, /Part 1: missing or empty: Needs, Detail, Check, Risk/);
  assert.match(bad.stdout, /Part 2: missing or empty: Files, Needs, Detail, Risk/);
  assert.match(bad.stdout, /Part 2: Check needs a command in backticks/);
  const hidden = run("lead.mjs", ["check", put(join(folder, "plan.md"), `${FULL_PLAN}\n## Part 3 - later\nTo be seen.\n`), "--project", project]);
  refuses(hidden, /write the heading "## Part 3 - later"/);
});

test("check lists a file:line that does not exist", () => {
  const { project, folder } = job({ start: false });
  const plan = put(join(folder, "plan.md"), `${FULL_PLAN}\nAlso src/gone.ts:4 and (src/a.ts:1).\n`);
  const result = run("lead.mjs", ["check", plan, "--project", project]);
  assert.match(passes(result), /do not open: src\/gone\.ts:4$/m);
  put(plan, FULL_PLAN.replace("src/a.ts:2", "src/gone.ts:4"));
  refuses(run("lead.mjs", ["check", plan, "--project", project]), /no path:line reference opens in the project/);
  put(plan, `${FULL_PLAN.replace("src/a.ts:2", "nothing")}\nNo code to cite: the project is empty.\n`);
  passes(run("lead.mjs", ["check", plan, "--project", project]));
});

test("check refuses a pointer in place of a plan", () => {
  const { project, folder } = job({ start: false });
  const pointer = `The full plan is in the file my tool saved. ${"It has six parts and names every file. ".repeat(7)}`.slice(0, 290);
  const result = run("lead.mjs", ["check", put(join(folder, "plan-neon.md"), pointer), "--project", project, "--own", "claude"]);
  refuses(result, /2\d\d characters is a pointer/);
  assert.match(result.stdout, /no heading names a part/);
});

test("check takes another seat's plan in its own format, and skips references in fenced code", () => {
  const { project, folder } = job({ start: false });
  const plan = put(join(folder, "plan-neon.md"), `${SEAT_PLAN}\n\`\`\`\n### Part X: example\nsrc/none.ts:9\n\`\`\`\n`);
  assert.match(passes(run("lead.mjs", ["check", plan, "--project", project, "--own", "claude"])), /\| neon \| \d+ \| 2 \| 1 \| 1 \| 0 \|/);
  assert.match(passes(run("lead.mjs", ["check", plan, "--project", project])), /No --own seat is known/);
  refuses(run("lead.mjs", ["check", plan, "--project", project, "--own", "neon"]), /write the heading/);
  put(plan, `## 1. Import\n${FILLER}\n\`\`\`\nsrc/a.ts:1\n\`\`\`\n`);
  refuses(run("lead.mjs", ["check", plan, "--project", project, "--own", "claude"]), /no path:line reference/);
});

test("a reference past the end of its file does not resolve; URLs and placeholders are skipped", () => {
  const { project, folder } = job({ start: false });
  put(join(folder, "research-1-x.md"), "a\n");
  put(join(folder, "../outside.md"), "a\n");
  put(join(project, "app/(auth)/[id]/page.tsx"), "a\nb\n");
  const text = "src/a.ts:2 src/a.ts:3 src/a.ts:2-1 src/a.ts:1–2 src/a.ts:0 http://localhost:3000 https://x.invalid/a.ts:5 <path>:12 src/<name>.ts:4 at 10:30 localhost:80 ../outside.md:1 research-1-x.md:1 [link](app/(auth)/[id]/page.tsx:2) `src/a.ts:2`";
  const report = lib.checkPlan(put(join(folder, "plan.md"), text), { project });
  assert.deepEqual(report.unresolved, ["src/a.ts:3", "src/a.ts:2-1", "src/a.ts:0", "../outside.md:1"]);
  assert.equal(report.resolved, 4);
});

test("a milestone file from the briefs.md template passes check once its blanks are filled", () => {
  const { project, folder } = job({ start: false });
  const briefs = readFileSync(new URL("../adapter/skills/orchestrate/references/briefs.md", import.meta.url), "utf8");
  const template = /## Milestone file\s+```\n([\s\S]*?)\n```/.exec(briefs)[1];
  const path = put(join(folder, "milestones/03-sign-in.md"), template);
  const empty = run("lead.mjs", ["check", path, "--project", project]);
  refuses(empty, /missing or empty: Result, Contents, Needs, Owns, Contracts, Files today, Rules, Decide first, Risk and effort, Demo, Out of scope/);
  assert.match(empty.stdout, /Check still has a <placeholder>/);
  const [above, below] = template.split("\n## Result\n");
  const filled = above.replace("# NN <name>", "# 03 Sign in").replace(/^Risk and effort: .*$/m, "Risk and effort: risky: high, it opens access").replace(/^Check: .*$/m, "Check: npm test gives 0 failures").replace(/<[^<>]*>/g, "none");
  put(path, `${filled}\n## Result\n${below}`);
  passes(run("lead.mjs", ["check", path, "--project", project]));
  const file = lib.readMilestone(path);
  assert.deepEqual([file.milestone, file.name, file.risky, file.hasResult], ["03", "Sign in", true, false]);
});

test("a plan.md whose parts are milestones is checked through its milestone files", () => {
  const { project, folder } = job({ start: false });
  discussion(folder, { milestones: { "01": {}, "02": { Demo: "" } } });
  refuses(run("lead.mjs", ["check", join(folder, "plan.md"), "--project", project]), /02-import\.md: missing or empty: Demo/);
});

test("an empty plan.md does not pass because milestone files exist", () => {
  const { project, folder } = job({ start: false });
  discussion(folder, { milestones: { "01": { "Files today": "src/a.ts:1" } } });
  const plan = join(folder, "plan.md");
  passes(run("lead.mjs", ["check", plan, "--project", project]));
  for (const text of ["", "\n \n", "# Plan\n", "<to be written>\n"]) refuses(run("lead.mjs", ["check", put(plan, text), "--project", project]), /  - plan\.md is empty/);
});

test("only a label with nothing, a comma or brackets before its colon starts a field", () => {
  const { project, folder } = job({ start: false });
  const check = (from, to) => run("lead.mjs", ["check", put(join(folder, "plan.md"), FULL_PLAN.replace(from, to)), "--project", project]);
  const files = "Files: `src/a.ts`";
  for (const prose of ["Files touched include `src/a.ts:1`", "Files touched include: src/a.ts", "Files:src/a.ts", "- Files touched: src/a.ts"]) refuses(check(files, prose), /Part 1: missing or empty: Files$/m);
  assert.match(check(files, "Files touched: x").stdout, /Full form: .*nothing, ", words" or " \(words\)" before the colon, and a space after it/);
  for (const label of ["Files, all new: src/a.ts", "Files (all new): src/a.ts", "Files (see src/a.ts:1): src/a.ts", "**Files:** src/a.ts", "**Files:**src/a.ts", "**Files**: src/a.ts", "**Files, all new**: src/a.ts", "__Files__ (new): src/a.ts", "1. **Files:** src/a.ts", "Files:\nsrc/a.ts"]) passes(check(files, label));
  const owns = (contracts, text = "src/a/**") => lib.readMilestone(put(join(folder, "milestones/01-a.md"), milestoneText("01", { Contracts: contracts, Owns: text }))).owns;
  assert.deepEqual(owns("the row type.\nOwns is checked in `src/db.ts:12`"), ["src/a/**"]);
  assert.deepEqual(owns("none", "**/*.sql"), ["**/*.sql", "**/*.sql/**"]);
});

test("a check with code of several backticks or fenced code is read as Markdown reads it", () => {
  const { project, folder } = job({ start: false });
  const check = (text) => run("lead.mjs", ["check", put(join(folder, "plan.md"), FULL_PLAN.replace("Check: `npm test` passes with 3 new tests.", `Check: ${text}`)), "--project", project]);
  const [two, fence] = ["``", "```"];
  for (const text of [`${two} echo \`date\` <x> ${two} prints the date`, `\n${fence}\necho \`date\` <x>\n${fence}\nprints the date`, `\n${fence}sh\necho '${fence}' <x>\n${fence}${fence}\nprints it`, "`npm test`: `0 failures`"]) passes(check(text));
  for (const text of [`${two}echo \`date\` now${two}`, `\n${fence}\necho \`date\` now\n${fence}`, `\n${fence}\necho '${fence}' now\n${fence}`]) refuses(check(text), /Part 1: Check needs a command in backticks and its expected result/);
  refuses(check(`${two}a \` b${two} gives <result>`), /Check still has a <placeholder>/);
});

test("owned folders are read from backticks, lists, braces and plain folder names", () => {
  const { folder } = job({ start: false });
  const owns = (text) => lib.readMilestone(put(join(folder, "milestones/01-a.md"), milestoneText("01", { Owns: text }))).owns;
  assert.deepEqual(owns("`src/a/**` with its tests, `test/a.test.ts`"), ["src/a/**", "test/a.test.ts", "test/a.test.ts/**"]);
  assert.deepEqual(owns("src/{a,b}/** (tests included)"), ["src/a/**", "src/b/**"]);
  for (const text of ["src/{a, b}/**", "`src/{a, b}/**`", "``src/{a, b}/**`` with its tests"]) assert.deepEqual(owns(text), ["src/a/**", "src/b/**"]);
  assert.deepEqual(owns("`src/a/**`, test/a.test.ts"), ["src/a/**", "test/a.test.ts", "test/a.test.ts/**"]);
  assert.deepEqual(owns("(`src/a/**`), and `test/a/**`; docs/*"), ["src/a/**", "test/a/**", "docs/*"]);
  assert.deepEqual(owns("\n```text\nsrc/a/**\ntest/b/**\n```"), ["src/a/**", "test/b/**"]);
  assert.deepEqual(owns("\n- src/a/\n- app/(auth)/**"), ["src/a/", "app/(auth)/**"]);
  assert.deepEqual(owns("none"), []);
  assert.ok(lib.insideGlobs("src/a/deep/x.ts", owns("src/a")));
  assert.ok(!lib.insideGlobs("src/ab/x.ts", owns("src/a")));
});

// ---- approve ----

test("approve wants every named seat's plan and comments, replies unless all are satisfied, and a saved checker reply; light skips only replies and checker", () => {
  const j = job();
  discussion(j.folder);
  passes(j.lead("discuss", j.folder, "--seats", "claude,neon"));
  const approve = (...more) => j.lead("approve", "--discussion", j.folder, "--words", "yes", ...more);
  const without = (name, why, ...more) => {
    const path = join(j.folder, name);
    renameSync(path, `${path}.away`);
    refuses(approve(...more), why);
    renameSync(`${path}.away`, path);
  };
  without("plan-neon.md", /plan-neon\.md: .*does not exist/);
  without("plan-claude.md", /plan-claude\.md: .*does not exist/);
  without("round-1-comments-neon.md", /round-1-comments-neon\.md is missing/);
  without("check-1.md", /check-1\.md is missing/);
  without("plan.md", /plan\.md: .*does not exist/);
  without("brief.md", /no ## Research/);
  refuses(j.lead("approve", "--discussion", j.folder, "--words", " "), /--words is empty/);
  put(join(j.folder, "round-1-comments-neon.md"), "NOT SATISFIED\n1. The importer loses the last row.\n");
  refuses(approve(), /round-1-replies-claude\.md is missing/);
  put(join(j.folder, "round-1-replies-claude.md"), "1. AGREE: fixed.\n");
  put(join(j.folder, "check-1.md"), CHECKER.replace("FAITHFUL", "1. A decision is missing. This is not FAITHFUL."));
  refuses(approve(), /check-2\.md is missing/);
  put(join(j.folder, "check-2.md"), "1. still wrong\n");
  refuses(approve(), /check-2\.md must start with the lines Task:, Model:, Family:/);
  put(join(j.folder, "check-2.md"), CHECKER);
  passes(approve());
  assert.deepEqual(j.job().approvals.map(({ milestone, words, owns }) => [milestone, words, owns]), [["01", "yes", ["src/one/**", "test/one.test.ts", "test/one.test.ts/**"]]]);
  assert.ok(j.job().discussions[0].approvedAt);

  const small = discussion(join(j.root, "small"), { milestones: { "02": {} } });
  rmSync(join(small, "check-1.md"));
  put(join(small, "round-1-comments-neon.md"), "1. A small thing.\n");
  passes(j.lead("discuss", small, "--seats", "claude,neon", "--light", "one label changes"));
  rmSync(join(small, "round-1-comments-claude.md"));
  refuses(j.lead("approve", "--discussion", small, "--words", "yes"), /round-1-comments-claude\.md is missing/);
  put(join(small, "round-1-comments-claude.md"), "SATISFIED\n");
  put(join(small, "milestones/02-import.md"), milestoneText("02", { "Risk and effort": "risky: high, it changes access" }));
  refuses(j.lead("approve", "--discussion", small, "--words", "yes"), /02 is risky, and a light discussion does not cover that/);
  put(join(small, "milestones/02-import.md"), milestoneText("02"));
  passes(j.lead("approve", "--discussion", small, "--words", "yes"));
});

test("a second discussion in its own folder does not pass on the first one's files", () => {
  const j = job();
  discussion(j.folder);
  passes(j.lead("discuss", j.folder, "--seats", "claude,neon"));
  passes(j.lead("approve", "--discussion", j.folder, "--words", "yes"));
  const second = join(j.root, "second");
  put(join(second, "plan.md"), "Builds on src/a.ts:1.\n");
  put(join(second, "milestones/01-again.md"), milestoneText("01"));
  refuses(j.lead("approve", "--discussion", second, "--words", "yes"), /not a registered discussion/);
  passes(j.lead("discuss", second, "--seats", "claude,neon"));
  const result = j.lead("approve", "--discussion", second, "--words", "yes");
  refuses(result, /plan-neon\.md: .*does not exist/);
  assert.match(result.stdout, /milestone 01 is already approved from/);
  assert.match(j.lead("discuss", j.folder, "--seats", "claude,neon").stdout, /Make a new folder/);
});

test("a seat with no open comments needs no reply file; a gpt checker does not count as another family for a Codex lead", () => {
  const j = job({ lead: "codex", seat: "sol" });
  discussion(j.folder, { seats: ["sol", "claude"] });
  put(join(j.folder, "plan-sol.md"), FULL_PLAN);
  put(join(j.folder, "plan-claude.md"), SEAT_PLAN);
  put(join(j.folder, "round-1-comments-sol.md"), "1. Your Part B has no check.\n");
  passes(j.lead("discuss", j.folder, "--seats", "sol,claude"));
  const approve = () => j.lead("approve", "--discussion", j.folder, "--words", "yes");
  const result = approve();
  refuses(result, /round-1-replies-claude\.md is missing/);
  assert.doesNotMatch(result.stdout, /round-1-replies-sol/);
  put(join(j.folder, "round-1-replies-claude.md"), "1. AGREE\n");
  for (const family of ["gpt", "codex"]) {
    put(join(j.folder, "check-1.md"), CHECKER.replace("Gemini", family));
    refuses(approve(), /check-1\.md is from your own family/);
  }
  put(join(j.folder, "check-1.md"), CHECKER.replace("Family: Gemini", "Family: gpt\nFallback: every other family is at its limit"));
  passes(approve());
});

test("a checker file needs another family, however it is written, and a reply under its header", () => {
  const j = job();
  discussion(j.folder);
  passes(j.lead("discuss", j.folder, "--seats", "claude,neon"));
  const approve = () => j.lead("approve", "--discussion", j.folder, "--words", "yes");
  const header = (family) => `Task: task-1\nModel: opus\nFamily: ${family}\n`;
  for (const family of ["`claude`", "**Claude**", '"claude"', "_claude_", "claude5"]) {
    put(join(j.folder, "check-1.md"), `${header(family)}\nFAITHFUL\n`);
    refuses(approve(), /check-1\.md is from your own family/);
  }
  put(join(j.folder, "check-1.md"), `${header("`gemini`")}\n1. A decision is missing.\n`);
  for (const reply of ["", "\n---\n", "\n<the reply, word for word>\n"]) {
    put(join(j.folder, "check-2.md"), `${header("gemini")}${reply}`);
    refuses(approve(), /check-2\.md has no reply under its header lines/);
  }
  put(join(j.folder, "check-2.md"), `${header("gemini")}\nFAITHFUL\n`);
  passes(approve());
});

test("a plan approved outside a discussion is found by its files", () => {
  const j = job();
  const elsewhere = join(j.root, "elsewhere");
  put(join(elsewhere, "plan.md"), "Builds on src/a.ts:1.\n");
  const path = put(join(elsewhere, "milestones/01-import.md"), milestoneText("01"));
  passes(j.lead("approve", "--external", "in another thread", "--discussion", elsewhere, "--words", "yes"));
  const named = () => lib.milestonesNamed(`Read ${path}.`, j.folder, j.job()).map(({ milestone, state }) => [milestone, state]);
  assert.deepEqual(named(), [["01", "approved"]]);
  assert.match(passes(j.lead("status")), /01: approved, outside a discussion/);
  put(path, milestoneText("01", { Contents: "more" }));
  assert.deepEqual(named(), [["01", "changed"]]);
  assert.match(passes(j.lead("status")), /01: CHANGED since its approval/);
  put(join(elsewhere, "milestones/02-new.md"), milestoneText("02"));
  assert.match(passes(j.lead("status")), /02: not approved/);
  assert.deepEqual(lib.planFolders(j.folder, j.job()), [j.folder, elsewhere]);
});

test("approve takes a plan from elsewhere, and a seat that was unavailable", () => {
  const j = job();
  put(join(j.folder, "plan.md"), "Builds on src/a.ts:1.\n");
  put(join(j.folder, "milestones/01-import.md"), milestoneText("01"));
  passes(j.lead("approve", "--external", "in the thread of last week", "--words", "yes, build it"));
  assert.equal(j.job().approvals[0].external, "in the thread of last week");

  const second = discussion(join(j.root, "second"), { milestones: { "02": {} } });
  rmSync(join(second, "plan-neon.md"));
  passes(j.lead("discuss", second, "--seats", "claude,neon"));
  refuses(j.lead("approve", "--discussion", second, "--words", "yes", "--without", "claude", "no time"), /that seat is yours/);
  passes(j.lead("approve", "--discussion", second, "--words", "yes", "--without", "neon", "at its limit"));

  const third = discussion(join(j.root, "third"), { milestones: { "03": {} }, seats: ["neon", "sol"] });
  j.setJob((content) => (content.leadSeat = "none"));
  passes(j.lead("discuss", third, "--seats", "neon,sol"));
  refuses(j.lead("approve", "--discussion", third, "--words", "yes", "--without", "neon", "limit", "--without", "sol", "limit"), /covers every seat/);
});

test("a milestone changed after approval is no longer approved, and filling in Result does not count as a change", () => {
  const j = job();
  discussion(j.folder);
  passes(j.lead("discuss", j.folder, "--seats", "claude,neon"));
  passes(j.lead("approve", "--discussion", j.folder, "--words", "yes"));
  const path = join(j.folder, "milestones/01-import.md");
  const state = () => lib.milestonesNamed(`Read ${j.folder}/rules.md, then ${path}.`, j.folder, j.job()).map((entry) => entry.state);
  assert.deepEqual(state(), ["approved"]);
  put(path, milestoneText("01").replace("<The lead fills this in at the merge.>", "Merged, and three rows seen."));
  assert.deepEqual(state(), ["approved"]);
  put(path, milestoneText("01", { Contents: "the importer and an exporter" }));
  assert.deepEqual(state(), ["changed"]);
  assert.match(passes(j.lead("status")), /01: CHANGED since its approval/);
  passes(j.lead("approve", "--milestone", "01", "--words", "yes, export too"));
  assert.deepEqual(state(), ["approved"]);
  refuses(j.lead("approve", "--milestone", "07", "--words", "yes"), /07 was never approved/);
});

// ---- scope and merge ----

test("merge refuses outside files, an unreviewed head, a dirty checkout, and the wrong branch, and leaves the branch where it was", () => {
  const b = building();
  b.launched("01");
  const head = b.build("one", { "src/one/x.ts": "x\n", "README.md": "r\n" });
  const same = (result, why) => {
    refuses(result, why);
    assert.equal(b.tip(), b.base);
    assert.deepEqual(b.job().merges, []);
  };
  refuses(b.lead("scope", "01", "--head", head), /OUTSIDE: 1 of 2[\s\S]*README\.md/);
  same(b.merge("01", head), /README\.md[\s\S]*--accept-outside/);
  const next = b.build("one-b", { "src/one/x.ts": "y\n" }, "one");
  same(b.merge("01", next, "--reviewed", head, "--accept-outside", "wanted"), /commits after the reviewed/);
  same(b.merge("01", head, "--demo", "ok"), /--demo must say/);
  put(join(b.project, "left.txt"), "x\n");
  same(b.merge("01", head), /uncommitted or untracked/);
  rmSync(join(b.project, "left.txt"));
  b.git("checkout", "-q", "-b", "elsewhere");
  same(b.merge("01", head), /is on elsewhere, not on work/);
  b.git("checkout", "-q", "work");
  same(b.merge("02", head, "--model", "p/m", "--effort", "low"), /02 has no approval/);
  passes(b.merge("01", next, "--reviewed", head, "--unreviewed", "one letter", "--accept-outside", "the readme names it"));
  assert.match(b.log(), /1 outside files accepted: the readme names it/);
  assert.equal(taskLog().at(-1).outsideEdits, 1);
});

test("merge undoes itself when the project check fails, and never resets a commit it did not make", () => {
  const b = building({ "01": {} }, "echo looking; test ! -e src/one/broken.ts");
  b.launched("01");
  const head = b.build("one", { "src/one/broken.ts": "x\n" });
  refuses(b.merge("01", head), /looking[\s\S]*The merge was undone/);
  assert.equal(b.tip(), b.base);
  assert.equal(b.git("status", "--porcelain"), "");

  b.git("merge", "-q", "--no-ff", "-m", "by hand", head);
  const byHand = b.tip();
  refuses(b.merge("01", head), /Nothing was undone/);
  assert.equal(b.tip(), byHand);

  const moving = building({ "01": {} }, "git commit -q --allow-empty -m meanwhile; false");
  moving.launched("01");
  refuses(moving.merge("01", moving.build("one", { "src/one/x.ts": "x\n" })), /was NOT undone/);
  assert.equal(moving.git("log", "-1", "--format=%s"), "meanwhile");
});

test("a merge with a conflict is taken back", () => {
  const b = building();
  b.launched("01");
  const head = b.build("one", { "src/one/x.ts": "theirs\n" });
  const tip = b.commit({ "src/one/x.ts": "ours\n" });
  refuses(b.merge("01", head), /conflicts in src\/one\/x\.ts/);
  assert.equal(b.tip(), tip);
  assert.equal(b.git("status", "--porcelain"), "");
});

test("merge writes review, merge, log line, and a task log entry that task-log.mjs accepts, once, also when it is run twice", () => {
  const b = building();
  b.launched("01");
  const head = b.build("one", { "src/one/x.ts": "x\n" });
  const before = taskLog().length;
  assert.match(passes(b.merge("01", head, "--rounds", "1", "--issues", "2", "--minutes", "12")), /merged 01 import-01/);
  assert.match(passes(b.merge("01", head, "--rounds", "1", "--issues", "2", "--minutes", "12")), /already merged/);
  const { reviews, merges, milestones } = b.job();
  assert.deepEqual([reviews.length, merges.length], [1, 1]);
  assert.deepEqual([merges[0].head, merges[0].merge, reviews[0].issues], [head, b.tip(), 2]);
  assert.equal(b.git("log", "-1", "--format=%s"), "Merge 01 import-01");
  assert.equal(b.log().match(/merged 01/g).length, 1);
  const entries = taskLog().slice(before);
  assert.equal(entries.length, 1);
  const { partId, provider, model, effort, project, tries, firstTry, reviewIssues, minutes } = entries[0];
  assert.deepEqual({ partId, provider, model, effort, project, tries, firstTry, reviewIssues, minutes }, { partId: milestones["01"].partId, provider: "claudeAgent", model: "opus", effort: "medium", project: "project", tries: 2, firstTry: false, reviewIssues: 2, minutes: 12 });
});

test("a merge that was cut off is recorded by running it again", () => {
  const b = building();
  b.launched("01");
  const head = b.build("one", { "src/one/x.ts": "x\n" });
  b.git("merge", "-q", "--no-ff", "-m", "Merge 01 import-01", head);
  const tip = b.tip();
  assert.match(passes(b.lead("status")), /merge with no record/);
  passes(b.merge("01", head));
  assert.equal(b.tip(), tip);
  assert.equal(b.job().merges[0].merge, tip);
  assert.doesNotMatch(passes(b.lead("status")), /merge with no record/);
});

test("a retried launch keeps its part id, and a self-built 00 on the working branch is recorded without a Git merge or a task log entry", () => {
  const b = building({ "00": { Owns: "src/**" }, "01": {} });
  b.launched("01");
  const first = b.job().milestones["01"];
  passes(b.lead("launched", "01", "--thread", "t-2", "--model", "claudeAgent_2/opus"));
  const second = b.job().milestones["01"];
  assert.equal(second.partId, first.partId);
  assert.deepEqual([second.provider, second.effort, second.threadId], ["claudeAgent_2", "medium", "t-2"]);

  const head = b.commit({ "src/base.ts": "x\n" });
  const before = taskLog().length;
  refuses(b.merge("00", head, "--model", "p/m", "--effort", "low"), /launched 00 --self-built/);
  passes(b.lead("launched", "00", "--self-built"));
  passes(b.merge("00", head));
  assert.equal(b.tip(), head);
  assert.equal(b.job().merges[0].merge, head);
  assert.equal(taskLog().length, before);
});

test("merge works with no launch record when model and effort are given, and refuses before merging when they are not", () => {
  const b = building();
  const head = b.build("one", { "src/one/x.ts": "x\n" });
  refuses(b.merge("01", head), /Add --model/);
  assert.equal(b.tip(), b.base);
  passes(b.merge("01", head, "--model", "mistral_vibe/deep", "--effort", "high"));
  assert.deepEqual([taskLog().at(-1).provider, taskLog().at(-1).model], ["mistral_vibe", "deep"]);
});

test("work that is recorded for one milestone is not recorded for another", () => {
  const b = building({ "00": { Owns: "src/**" }, "01": {}, "02": {}, "03": { Owns: "src/**" } });
  for (const number of ["01", "02"]) b.launched(number);
  for (const number of ["00", "03"]) passes(b.lead("launched", number, "--self-built"));
  const built = b.commit({ "src/base.ts": "x\n" });
  passes(b.merge("00", built));
  const head = b.build("one", { "src/one/x.ts": "x\n" });
  passes(b.merge("01", head));
  const before = [b.job(), b.log(), b.tip(), taskLog().length];
  refuses(b.merge("02", head), /is already recorded as milestone 01\. Give the head of 02's own work/);
  refuses(b.lead("scope", "02", "--head", head), /already recorded as milestone 01/);
  refuses(b.merge("03", built), /already recorded as milestone 00/);
  assert.deepEqual([b.job(), b.log(), b.tip(), taskLog().length], before);
});

test("a blank reviewer, review, task or effort is refused before anything is merged", () => {
  const b = building();
  const head = b.build("one", { "src/one/x.ts": "x\n" });
  for (const [option, value] of [["--review", ""], ["--reviewer", "  "], ["--effort", " "]]) refuses(b.merge("01", head, "--model", "p/m", "--effort", "low", option, value), new RegExp(`${option} is empty`));
  refuses(b.lead("launched", "01", "--model", "p/m", "--effort", " "), /--effort is empty/);
  assert.equal(b.tip(), b.base);
  assert.deepEqual(b.job().reviews, []);
  const joined = (task, reviewer) => b.lead("joined", "--head", b.base, "--task", task, "--reviewer", reviewer);
  refuses(joined("", "neon"), /--task is empty/);
  refuses(joined("t", " "), /--reviewer is empty/);
  assert.equal(b.job().joined, null);
});

test("a review of the base or older is refused", () => {
  const b = building();
  b.launched("01");
  const older = b.base;
  const base = b.commit({ "notes.md": "n\n" });
  const head = b.build("one", { "src/one/x.ts": "x\n" });
  for (const reviewed of [base, older]) refuses(b.merge("01", head, "--reviewed", reviewed, "--unreviewed", "all of it"), /is the base or older/);
  assert.equal(b.tip(), base);
});

test("scope check with --end-state ignores files that came in with a merge of the working branch", () => {
  const b = building();
  b.launched("01");
  b.build("one", { "src/one/x.ts": "x\n" });
  const tip = b.commit({ "shared.ts": "s\n" });
  b.git("checkout", "-q", "one");
  b.git("merge", "-q", "--no-ff", "-m", "update", "work");
  const head = b.git("rev-parse", "HEAD");
  b.git("checkout", "-q", "work");
  const args = ["--repo", b.project, "--base", tip, "--head", head, "--allow", "src/one/**"];
  assert.equal(run("scope-check.mjs", args).status, 1, "the log form flags the merged file");
  assert.equal(run("scope-check.mjs", [...args, "--end-state"]).status, 0);
  assert.match(passes(b.lead("scope", "01", "--head", head)), /OK: 1 changed files/);
  passes(b.merge("01", head));
});

// ---- status, stop, start ----

test("status and stop ignore merges from before the job and merges inside a session's branch", () => {
  const b = building();
  b.build("old", { "old.ts": "x\n" });
  b.git("merge", "-q", "--no-ff", "-m", "before the job", "old");
  passes(b.lead("branch", "--name", "work", "--checkout", b.project, "--check", "true", "--base", b.tip()));
  b.launched("01");
  b.build("one", { "src/one/x.ts": "x\n" });
  b.build("helper", { "src/one/y.ts": "y\n" });
  b.git("checkout", "-q", "one");
  b.git("merge", "-q", "--no-ff", "-m", "inside the session", "helper");
  const head = b.git("rev-parse", "HEAD");
  b.git("checkout", "-q", "work");
  passes(b.merge("01", head));
  const text = passes(b.lead("status"));
  assert.doesNotMatch(text, /merge with no record/);
  assert.match(text, /1 commits since the last joined review/);
  passes(b.lead("joined", "--head", b.tip(), "--task", "task-9", "--reviewer", "neon"));
  const path = join(b.folder, "milestones/01-import.md");
  refuses(b.lead("stop"), /01 has no Result yet/);
  put(path, readFileSync(path, "utf8").replace(/<The lead.*>/, "Merged."));
  passes(b.lead("stop"));
  assert.equal(lib.readRecord(b.thread), null);
  assert.ok(existsSync(join(b.folder, "job.json")));
});

test("stop refuses while commits have no review, and --force writes the reason", () => {
  const b = building();
  b.commit({ "src/fix.ts": "x\n" });
  refuses(b.lead("stop"), /1 commits since the last joined review/);
  b.launched("01");
  refuses(b.lead("stop"), /01 was launched and is not merged/);
  assert.equal(b.lead("stop", "--force").status, 2, "a reason is needed");
  passes(b.lead("stop", "--force", "the user ended the job"));
  assert.match(b.log(), /stopped with --force: the user ended the job/);
  assert.equal(lib.readRecord(b.thread), null);
});

test("a job whose job.json is gone can be stopped", () => {
  const j = job();
  rmSync(join(j.folder, "job.json"));
  assert.match(j.lead("status").stderr, /has no job\.json\. Run lead\.mjs stop, then lead\.mjs start/);
  assert.match(passes(j.lead("stop")), /job\.json was already gone, so nothing was checked/);
  assert.equal(lib.readRecord(j.thread), null);
  passes(j.lead(...j.startArgs));
});

// The project check fails when two of them overlap, so it also catches two merges that hold the lock together.
const ALONE = "mkdir ../busy && sleep 1 && rmdir ../busy";
const mergesAtOnce = (b, ...calls) => Promise.all(calls.map(([number, head]) => new Promise((done) => {
  const args = ["merge", number, "--head", head, "--review", "t", "--reviewer", "neon", "--reviewed", head, "--issues", "0", "--rounds", "0", "--demo", "opened it and saw three rows"];
  const child = spawn(process.execPath, [tool("lead.mjs"), ...args], { env: { ...process.env, ...b.env } });
  let stdout = "";
  child.stdout.on("data", (text) => (stdout += text));
  child.on("close", (status) => done({ status, stdout, stderr: "", waits: /REFUSED: another merge of this job is running \(process \d+\)\. Wait .* run this again/.test(stdout) }));
})));
const noLock = (b) => assert.deepEqual(readdirSync(b.folder).filter((name) => name.includes("lock")), []);

test("the same merge started twice at once is made and recorded once", async () => {
  const b = building({ "01": {} }, ALONE);
  b.launched("01");
  const head = b.build("one", { "src/one/x.ts": "x\n" });
  const before = taskLog().length;
  const results = await mergesAtOnce(b, ["01", head], ["01", head], ["01", head]);
  assert.deepEqual(results.map(({ status, waits }) => [status, waits]).sort(), [[0, false], [1, true], [1, true]], results.map(say).join("\n"));
  assert.match(passes(b.merge("01", head)), /already merged/);
  assert.equal(b.git("rev-list", "--merges", "--count", "work"), "1");
  assert.deepEqual([b.job().merges.length, b.job().reviews.length, taskLog().length - before], [1, 1, 1]);
  noLock(b);
});

test("the same merge started twice at once with a failing check is undone and never recorded", async () => {
  const b = building({ "01": {} }, `${ALONE}; false`);
  b.launched("01");
  const head = b.build("one", { "src/one/x.ts": "x\n" });
  const results = await mergesAtOnce(b, ["01", head], ["01", head]);
  assert.deepEqual(results.map(({ status }) => status), [1, 1]);
  assert.equal(results.filter(({ waits }) => waits).length, 1);
  assert.equal(results.filter(({ stdout }) => /The merge was undone/.test(stdout)).length, 1, results.map(say).join("\n"));
  assert.deepEqual([b.tip(), b.git("status", "--porcelain"), b.job().merges], [b.base, "", []]);
  noLock(b);
});

test("two milestones merged at once do not undo or build on each other", async () => {
  const b = building({ "01": {}, "02": { Owns: "src/two/**" } }, `${ALONE} && test ! -e src/two/broken.ts`);
  for (const number of ["01", "02"]) b.launched(number);
  const calls = [["01", b.build("one", { "src/one/x.ts": "x\n" })], ["02", b.build("two", { "src/two/broken.ts": "x\n" })]];
  const results = await mergesAtOnce(b, ...calls);
  assert.equal(results.filter(({ waits }) => waits).length, 1, results.map(say).join("\n"));
  const final = results.map((result, i) => (result.waits ? b.merge(...calls[i]) : result));
  passes(final[0]);
  refuses(final[1], /The merge was undone/);
  assert.deepEqual(b.job().merges.map(({ milestone, merge }) => [milestone, merge]), [["01", b.tip()]]);
  assert.equal(b.git("rev-list", "--merges", "--count", "work"), "1");
  noLock(b);
});

test("a merge lock is taken over only when its process is gone, by one run at a time", async () => {
  const b = building({ "01": {}, "02": { Owns: "src/two/**" } }, ALONE);
  for (const number of ["01", "02"]) b.launched(number);
  const calls = [["01", b.build("one", { "src/one/x.ts": "x\n" })], ["02", b.build("two", { "src/two/x.ts": "x\n" })]];
  const lockOf = (pid) => put(join(b.folder, `merge-${pid}.lock`), "");
  const alive = lockOf(process.pid);
  const past = new Date(Date.now() - 86400000);
  utimesSync(alive, past, past);
  refuses(b.merge(...calls[0]), new RegExp(`process ${process.pid}\\)\\. Wait`));
  assert.ok(existsSync(alive));
  rmSync(alive);

  lockOf(spawnSync("true").pid);
  const results = await mergesAtOnce(b, ...calls);
  assert.deepEqual(results.map(({ status, waits }) => [status, waits]).sort(), [[0, false], [1, true]], results.map(say).join("\n"));
  noLock(b);
});

test("a joined review is due after three merges", () => {
  const b = building({ "01": {}, "02": { Owns: "src/two/**" }, "03": { Owns: "src/three/**" } });
  const results = ["one", "two", "three"].map((name, i) => {
    b.launched(`0${i + 1}`);
    return passes(b.merge(`0${i + 1}`, b.build(name, { [`src/${name}/x.ts`]: "x\n" })));
  });
  assert.doesNotMatch(results[1], /Joined review due/);
  assert.match(results[2], /Joined review due: 3 merges/);
});

test("start refuses a folder another thread leads, and take-over moves it", () => {
  const j = job({ thread: "thread:delegated-task:command%3Amcp%3Aone" });
  const other = { ...j.env, T3CODE_THREAD_ID: "mcp:launch:0a1b" };
  refuses(run("lead.mjs", j.startArgs, other), /thread:delegated-task:command%3Amcp%3Aone already leads/);
  passes(run("lead.mjs", [...j.startArgs, "--take-over"], other));
  assert.equal(lib.readRecord(j.thread), null);
  assert.equal(lib.readRecord("mcp:launch:0a1b").jobFolder, j.folder);
  assert.equal(statSync(join(lib.leadsFolder(), "mcp:launch:0a1b.json")).mode & 0o777, 0o600);
  assert.equal(statSync(lib.leadsFolder()).mode & 0o777, 0o700);
  for (const [id, why] of [["a/b", /cannot be a file name/], ["x".repeat(201), /cannot be a file name/], ["", /T3CODE_THREAD_ID is not set/]]) refuses(run("lead.mjs", j.startArgs, { ...j.env, T3CODE_THREAD_ID: id }), why);
});

test("take-over keeps job.json and removes the old record", () => {
  const j = job();
  passes(j.lead("discuss", j.folder, "--seats", "claude,neon"));
  const before = j.job();
  assert.match(passes(j.lead(...j.startArgs)), /nothing changed/);
  passes(run("lead.mjs", [...j.startArgs, "--take-over"], { ...j.env, T3CODE_THREAD_ID: `${j.thread}-new`, CLAUDE_CODE_SESSION_ID: "session-2" }));
  assert.deepEqual(j.job(), before);
  assert.equal(lib.readRecord(j.thread), null);
  assert.deepEqual(lib.owes(lib.readRecord(`${j.thread}-new`), "session-2"), []);
  passes(run("lead.mjs", ["stop"], { T3CODE_THREAD_ID: `${j.thread}-new` }));
  passes(j.lead(...j.startArgs));
  assert.deepEqual(j.job(), before, "a job started again keeps its approvals");
});

test("a Codex lead is found by its session, and codex.active lasts as long as the last Codex job", () => {
  const marker = join(lib.leadsFolder(), "codex.active");
  for (const record of lib.allRecords()) if (record.lead === "codex") lib.removeRecord(record.threadId);
  const [one, two] = [job({ lead: "codex", seat: "none" }), job({ lead: "codex", seat: "none", thread: "codex-two" })];
  assert.equal(lib.recordOfSession("codex-1").lead, "codex");
  passes(two.lead(...two.startArgs, "--take-over"));
  assert.ok(existsSync(marker));
  passes(one.lead("stop"));
  assert.ok(existsSync(marker));
  passes(two.lead("stop"));
  assert.ok(!existsSync(marker));
});

test("stop --all-stale removes only records older than 30 days", () => {
  const [old, fresh] = [job(), job()];
  const past = new Date(Date.now() - 31 * 86400000);
  utimesSync(join(lib.leadsFolder(), `${old.thread}.json`), past, past);
  passes(run("lead.mjs", ["stop", "--all-stale"]));
  assert.equal(lib.readRecord(old.thread), null);
  assert.ok(lib.readRecord(fresh.thread));
});

test("status says whether the hooks are installed for this login", () => {
  const j = job();
  const config = join(j.root, "login");
  const status = () => passes(run("lead.mjs", ["status"], { ...j.env, CLAUDE_CONFIG_DIR: config }));
  assert.match(status(), /Hooks: not installed in/);
  put(join(config, "settings.json"), '{"hooks":{"SessionStart":[{"hooks":[{"command":"sh ~/.agents/pstack-t3/tools/lead-hook.sh"}]}]}}');
  assert.match(status(), /Hooks: installed in/);
  put(join(lib.leadsFolder(), "errors.log"), "first\nlast one\n");
  assert.match(status(), /Last hook error: last one/);
});

// ---- What the hook uses ----

test("allow opens each gate once and leaves a line in log.md", () => {
  const j = job();
  for (const gate of lib.GATES) passes(j.lead("allow", gate, "--reason", "it misread me"));
  assert.equal(lib.takeAllow(j.thread, "merge"), true);
  assert.equal(lib.takeAllow(j.thread, "merge"), false);
  assert.equal(lib.takeAllow(j.thread, "edit"), true);
  refuses(j.lead("allow", "all", "--reason", "x"), /there is no gate "all"/);
  assert.match(j.log(), /allow merge: it misread me/);
  assert.match(passes(j.lead("status")), /Uses of allow:\n  - .*allow reread/);
});

test("a session owes what was set for it, and one never seen before is told apart", () => {
  const j = job();
  assert.deepEqual(lib.owes(lib.readRecord(j.thread), "session-1"), []);
  assert.equal(lib.owes(lib.readRecord(j.thread), "session-9"), undefined);
  lib.updateSession(j.thread, "session-9", (session) => Object.assign(session, { owesSkill: true, owesState: true }));
  assert.deepEqual(lib.owes(lib.readRecord(j.thread), "session-9"), ["skill", "state"]);
  lib.updateSession(j.thread, "session-9", (session) => void (session.owesState = false));
  assert.deepEqual(lib.owes(lib.readRecord(j.thread), "session-9"), ["skill"]);
  assert.deepEqual(lib.owes(lib.readRecord(j.thread), "session-1"), []);
});

test("a taken lock loses the write and nothing else, and a lock left behind is removed", () => {
  const j = job();
  const lock = join(lib.leadsFolder(), `${j.thread}.json.lock`);
  mkdirSync(lock);
  assert.equal(lib.updateRecord(j.thread, (record) => void (record.mark = 1)), false);
  assert.ok(existsSync(lock));
  const past = new Date(Date.now() - 6000);
  utimesSync(lock, past, past);
  assert.equal(lib.updateRecord(j.thread, (record) => void (record.mark = 2)), true);
  assert.ok(!existsSync(lock));
  assert.equal(lib.readRecord(j.thread).mark, 2);
  put(join(lib.leadsFolder(), "broken.json"), "{");
  assert.equal(lib.readRecord("broken"), null);
  assert.equal(lib.updateRecord("nobody", () => {}), false);
});

test("updateJob writes nothing when change says so", () => {
  const j = job();
  const [path, before] = [join(j.folder, "job.json"), j.job()];
  const past = new Date(Date.now() - 60000);
  utimesSync(path, past, past);
  assert.deepEqual(lib.updateJob(j.folder, () => false), before);
  assert.deepEqual(j.job(), before);
  assert.equal(statSync(path).mtimeMs, past.getTime());
  assert.equal(lib.updateJob(j.folder, (content) => void (content.mark = 1)).mark, 1);
  assert.equal(j.job().mark, 1);
});

test("a text names registered folders and milestone files by their full path only", () => {
  const { folder } = job({ start: false });
  const [first, second] = [join(HOME, "plans/a"), join(HOME, "plans/a-2")];
  const content = { discussions: [{ dir: first }, { dir: second }], approvals: [] };
  const named = (text) => lib.discussionsNamed(text, content).map(({ dir }) => dir);
  assert.deepEqual(named(`From ${second}, read only: brief.md. Earlier: ${first}.`), [second, first]);
  assert.deepEqual(named("From ~/plans/a, read only: brief.md"), [first]);
  assert.deepEqual(named(`${first}-3 and /x${first}`), []);
  put(join(second, "milestones/02-b.md"), milestoneText("02"));
  const files = lib.milestonesNamed(`Read ${second}/milestones/02-b.md, then \`${folder}/milestones/09-z.md\` and milestones/02-b.md`, folder, content);
  assert.deepEqual(files.map(({ milestone, state }) => [milestone, state]), [["02", "unapproved"], [undefined, "missing"]]);
});

test("research is a saved report or a real reason", () => {
  const { folder } = job({ start: false });
  const problem = (text) => lib.researchProblem(dirname(put(join(folder, "brief.md"), text)));
  assert.match(problem("# Brief\n"), /no ## Research section/);
  assert.match(problem("## Research\n- research-1-api.md\n"), /lists no research/);
  assert.match(problem("## Research\nnone: small\n"), /40 characters/);
  assert.equal(problem(`## Research\nnone: ${"the lead has read this code already, ".repeat(2)}\n`), undefined);
  put(join(folder, "research-1-api.md"), "x\n");
  assert.equal(problem("## Research\n- `research-1-api.md`: rechecked\n"), undefined);
});

test("--help lists every command with its options, and a wrong call says how", () => {
  const help = passes(run("lead.mjs", ["--help"]));
  for (const name of ["start", "discuss", "check", "approve", "branch", "launched", "scope", "merge", "joined", "allow", "status", "stop"]) assert.match(help, new RegExp(`^${name}\\b`, "m"));
  for (const option of ["--take-over", "--light", "--own", "--external", "--without", "--self-built", "--same-family", "--accept-outside", "--unreviewed", "--all-stale"]) assert.ok(help.includes(option), option);
  const wrong = run("lead.mjs", ["merge", "01", "--head", "HEAD"]);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /missing: --review[\s\S]*usage: lead\.mjs merge <NN>/);
});
