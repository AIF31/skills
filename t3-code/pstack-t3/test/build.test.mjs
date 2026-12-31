import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { build, check, inLinkedWorktree, link, linkInstall, tilde, write } from "../scripts/build.mjs";

function put(root, path, body) {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), body);
}

function fixture({ extraTerm = "" } = {}) {
  const root = mkdtempSync(join(tmpdir(), "pstack-t3-up-"));
  put(root, "scripts/generate-pstack-harness-trees.mjs", `const TERMS = [\n  { key: "\`Task\`", re: /x/ },\n  { key: '\`environment: "cloud"\`', re: /y/ },${extraTerm}\n];\n`);
  put(root, "pstack/plugin.json", JSON.stringify({ name: "pstack", version: "9.9.9" }));
  put(root, "pstack/LICENSE", "MIT\n");
  put(root, "pstack/README.md", "# pstack\n\n<details>\n<summary>all skills</summary>\n\n| skill | use |\n|---|---|\n| [`/alpha`](./skills/alpha/SKILL.md) | a |\n| [`/beta`](./skills/beta/SKILL.md) | b |\n| [`/automate-me`](./skills/automate-me/SKILL.md) | c |\n\n</details>\n");
  put(root, "pstack/skills/alpha/SKILL.md", '---\nname: alpha\ndescription: "Use for /alpha."\ndisable-model-invocation: true\n---\n\n# Alpha\n\nSpawn a `Task` and run the **beta** skill. See [guide](../../docs/guide/README.md) and [automations](../../automations/x.md).\n');
  put(root, "pstack/skills/alpha/references/prompt.md", "Prompt.\n");
  put(root, "pstack/skills/beta/SKILL.md", "---\nname: beta\ndescription: Plain skill.\n---\n\n# Beta\n\nNothing Cursor-specific.\n");
  put(root, "pstack/skills/automate-me/SKILL.md", "---\nname: automate-me\ndescription: Automations.\n---\n\n# Automate\n\nPlain.\n");
  put(root, "pstack/skills/make-bot-ui/SKILL.md", "---\nname: make-bot-ui\ndescription: Bot UI.\n---\n\n# Bot UI\n\nPlain.\n");
  put(root, "pstack/skills/poteto-mode/SKILL.md", "---\nname: poteto-mode\ndescription: Router.\ndisable-model-invocation: true\n---\n\n# Poteto mode\n\nUse `run_in_background: true`.\n");
  put(root, "pstack/skills/poteto-mode/playbooks/babysit.md", "### Babysit\n\nRun `scripts/watch-pr/watch-pr` under `/loop`.\n");
  put(root, "pstack/skills/setup-pstack/SKILL.md", "---\nname: setup-pstack\ndescription: Setup.\n---\n\n# Setup\n\nPlain.\n");
  put(root, "pstack/skills/poteto-mode/scripts/run.sh", "#!/bin/sh\n");
  chmodSync(join(root, "pstack/skills/poteto-mode/scripts/run.sh"), 0o755);
  put(root, "pstack/agents/poteto-agent.md", "agent\n");
  put(root, "pstack/docs/guide/README.md", "guide\n");
  put(root, "pstack/automations/x.md", "x\n");
  return root;
}

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "pstack-t3-out-"));
  return { out: join(dir, "out"), models: join(dir, "models.md"), agentsSkills: join(dir, "agents"), claudeSkills: join(dir, "claude"), dir };
}

const body = (result, path) => result.files.get(path).bytes.toString("utf8");

test("wraps only skills that use Cursor names, with the absolute adapter path", () => {
  const paths = scratch();
  const result = build({ upstream: fixture(), ...paths });
  assert.deepEqual(result.problems, []);
  assert.match(body(result, "skills/alpha/SKILL.md"), new RegExp(`# Alpha\\n\\nIn T3 Code, read \\[the T3 Code adapter\\]\\(${resolve(paths.out)}/docs/harness/t3-code.md\\)`));
  assert.doesNotMatch(body(result, "skills/beta/SKILL.md"), /T3 Code adapter/);
});

test("launchers adapt command names and preserve the manual-only flag", () => {
  const paths = scratch();
  const result = build({ upstream: fixture(), ...paths });
  assert.deepEqual(result.exposed, ["alpha", "beta", "poteto-mode", "setup-pstack", "discuss", "orchestrate"]);
  const alpha = body(result, "launchers/pstack-alpha/SKILL.md");
  assert.match(alpha, /^---\nname: pstack-alpha\ndescription: "Use for \$pstack-alpha."\ndisable-model-invocation: true\n---/);
  assert.match(alpha, new RegExp(`Read \`${resolve(paths.out)}/skills/alpha/SKILL.md\``));
  assert.ok(result.files.has("launchers/pstack-alpha/agents/openai.yaml"));
  assert.doesNotMatch(body(result, "launchers/pstack-beta/SKILL.md"), /disable-model-invocation/);
  assert.ok(!result.files.has("launchers/pstack-beta/agents/openai.yaml"));
  assert.ok(!result.files.has("launchers/pstack-automate-me/SKILL.md"), "automate-me stays unexposed");
});

test("adapter placeholders are filled and no generated markdown keeps one", () => {
  const paths = scratch();
  const result = build({ upstream: fixture(), ...paths });
  const adapter = body(result, "docs/harness/t3-code.md");
  assert.ok(adapter.includes(resolve(paths.models)));
  for (const [path, entry] of result.files) if (path.endsWith(".md")) assert.doesNotMatch(entry.bytes.toString("utf8"), /\{\{[A-Z]+\}\}/, path);
});

test("links to files left out of the tree point at GitHub, links inside it stay relative", () => {
  const result = build({ upstream: fixture(), ...scratch() });
  const alpha = body(result, "skills/alpha/SKILL.md");
  assert.ok(alpha.includes("](../../docs/guide/README.md)"));
  assert.ok(alpha.includes("](https://github.com/cursor/plugins/blob/main/pstack/automations/x.md)"));
});

test("mapping lists every skill and playbook with the adapter rows it needs", () => {
  const result = build({ upstream: fixture(), ...scratch() });
  const mapping = body(result, "MAPPING.md");
  assert.match(mapping, /\| `alpha` \| `\$pstack-alpha` \| Run another pstack skill, `Task` \|/);
  assert.match(mapping, /\| `automate-me` \| none: /);
  assert.match(mapping, /\| `babysit` \| Cursor's `\/loop`, `scripts\/watch-pr\/watch-pr` \|/);
});

test("fails when upstream adds an adapter term this generator does not know", () => {
  const result = build({ upstream: fixture({ extraTerm: '\n  { key: "brand-new", re: /z/ },' }), ...scratch() });
  assert.deepEqual(result.problems, ['upstream adapter term "brand-new" is not in UPSTREAM_TERMS']);
});

test("check reports drift after a hand edit and write keeps executable bits", () => {
  const paths = scratch();
  const result = build({ upstream: fixture(), ...paths });
  write(result.files, paths.out);
  assert.deepEqual(check(result.files, paths.out), []);
  assert.ok(lstatSync(join(paths.out, "skills/poteto-mode/scripts/run.sh")).mode & 0o100);
  writeFileSync(join(paths.out, "skills/beta/SKILL.md"), "edited\n");
  assert.deepEqual(check(result.files, paths.out), ["skills/beta/SKILL.md"]);
});

test("write refuses to replace a folder it did not generate", () => {
  const paths = scratch();
  put(paths.out, "precious.txt", "keep\n");
  assert.throws(() => write(build({ upstream: fixture(), ...paths }).files, paths.out), /Refusing to replace/);
  assert.equal(readFileSync(join(paths.out, "precious.txt"), "utf8"), "keep\n");
});

test("link is idempotent, prunes stale launchers, and never touches foreign entries", () => {
  const paths = scratch();
  write(build({ upstream: fixture(), ...paths }).files, paths.out);
  mkdirSync(join(paths.claudeSkills, "pstack-beta"), { recursive: true });
  const first = link({ ...paths, launchers: ["pstack-alpha", "pstack-beta"] });
  assert.equal(first.created.length, 3);
  assert.deepEqual(first.refused, [join(paths.claudeSkills, "pstack-beta")]);
  assert.equal(readlinkSync(join(paths.claudeSkills, "pstack-alpha")), "../agents/pstack-alpha");
  assert.ok(existsSync(join(paths.claudeSkills, "pstack-alpha", "SKILL.md")), "claude link resolves through the agents link");

  const second = link({ ...paths, launchers: ["pstack-alpha"] });
  assert.deepEqual(second.created, []);
  assert.deepEqual(second.removed, [join(paths.agentsSkills, "pstack-beta")]);
  assert.ok(existsSync(join(paths.claudeSkills, "pstack-beta")), "a real folder is never removed");

  symlinkSync("/elsewhere", join(paths.agentsSkills, "pstack-other"));
  link({ ...paths, launchers: ["pstack-alpha"] });
  assert.equal(readlinkSync(join(paths.agentsSkills, "pstack-other")), "/elsewhere", "a foreign link is never removed");
});

test("real upstream builds with no problems", { skip: !process.env.PSTACK_UPSTREAM && "set PSTACK_UPSTREAM to a cursor/plugins checkout" }, () => {
  const result = build({ upstream: process.env.PSTACK_UPSTREAM, ...scratch() });
  assert.deepEqual(result.problems, []);
  assert.ok(result.exposed.includes("poteto-mode"));
});

test("T3 setup and help use the requested model path without Cursor installation instructions", () => {
  const paths = scratch();
  const upstream = fixture();
  put(upstream, "pstack/skills/poteto-help/SKILL.md", "---\nname: poteto-help\ndescription: Help.\ndisable-model-invocation: true\n---\n\n# Help\n\nInstall with /add-plugin pstack.\n");
  const result = build({ upstream, ...paths });
  const setup = body(result, "skills/setup-pstack/SKILL.md");
  const help = body(result, "skills/poteto-help/SKILL.md");
  assert.ok(setup.includes(resolve(paths.models)));
  assert.ok(help.includes(resolve(paths.models)));
  assert.doesNotMatch(setup + help, /\.cursor\/rules|add-plugin|Custom Mode|alwaysApply/);
  assert.ok(setup.includes("documentation"));
  assert.ok(setup.includes("review of GPT work"));
});

test("operational model instructions no longer offer unavailable Cursor slugs or fallback substitutions", () => {
  const upstream = fixture();
  put(upstream, "pstack/skills/how/SKILL.md", '---\nname: how\ndescription: How.\n---\n\n# How\n\nEvery spawn is a Task subagent with `subagent_type: generalPurpose`. Explorers use `grok-4.7-xhigh-fast`.\n');
  put(upstream, "pstack/skills/poteto-mode/playbooks/feature.md", 'Delegate using your configured feature model (default `grok-4.7-xhigh-fast`).\n');
  put(upstream, "pstack/skills/poteto-mode/SKILL.md", '---\nname: poteto-mode\ndescription: Router.\n---\n\n# Poteto mode\n\n## Subagents\n\nUse `run_in_background: true` and raise effort up to max.\n\n## Writing the reply\n\nKeep the evidence.\n');
  const result = build({ upstream, ...scratch() });
  assert.doesNotMatch(body(result, "skills/how/SKILL.md"), /grok-4\.7|Task subagent/);
  assert.doesNotMatch(body(result, "skills/poteto-mode/playbooks/feature.md"), /grok-4\.7/);
  assert.doesNotMatch(body(result, "skills/poteto-mode/SKILL.md"), /run_in_background: true|up to max/);
  assert.ok(body(result, "skills/poteto-mode/SKILL.md").includes("Keep the evidence."));
});

test("pstack 0.15.48 wording routes through the T3 Model policy and any Cursor slug is replaced", () => {
  const upstream = fixture();
  put(upstream, "pstack/skills/how/SKILL.md", '---\nname: how\ndescription: How.\n---\n\n# How\n\nSpawn one Task subagent with `subagent_type: generalPurpose` and `readonly: true` that explores and explains in one pass. Give it the user\'s question and this brief:\n\n> Explain it.\n');
  put(upstream, "pstack/skills/arena/SKILL.md", '---\nname: arena\ndescription: Arena.\n---\n\n# Arena\n\n3. Pick the runners from the `arena runners` line, by default `gemini-4-neon-xhigh`. If the Task tool rejects a slug, use the nearest valid slug.\n');
  put(upstream, "pstack/skills/poteto-mode/playbooks/bug-fix.md", 'Delegate using your configured bug-fix model (default `claude-opus-5-5-xhigh-fast`).\n');
  const result = build({ upstream, ...scratch() });
  assert.deepEqual(result.problems, []);
  const how = body(result, "skills/how/SKILL.md");
  assert.match(how, /T3 Model policy[\s\S]*`how explainer`/);
  assert.doesNotMatch(how, /Task subagent/);
  assert.ok(how.includes("> Explain it."));
  const arena = body(result, "skills/arena/SKILL.md");
  assert.match(arena, /T3 Model policy/);
  assert.doesNotMatch(arena, /gemini-4|nearest valid slug/);
  assert.ok(body(result, "skills/poteto-mode/playbooks/bug-fix.md").includes("(fallback per T3 Model policy)"));
});

test("fails when a skill still starts agents without the T3 Model policy", () => {
  const upstream = fixture();
  put(upstream, "pstack/skills/how/SKILL.md", '---\nname: how\ndescription: How.\n---\n\n# How\n\nLaunch a helper subagent in some new wording.\n');
  const result = build({ upstream, ...scratch() });
  assert.ok(result.problems.some((problem) => problem.includes("skills/how/SKILL.md starts agents without the T3 Model policy")));
});

test("team routing and its tools are generated, and each Mistral rule has its adapter wording", () => {
  const paths = scratch();
  const result = build({ upstream: fixture(), ...paths });
  assert.deepEqual(result.problems, []);
  const team = body(result, "docs/harness/t3-team.md");
  assert.ok(team.includes(resolve(paths.models)));
  for (const [, name] of team.matchAll(/tools\/([a-z-]+\.mjs)/g)) assert.ok(result.files.has(`tools/${name}`), name);
  for (const name of ["scope-check.mjs", "task-log.mjs"]) assert.ok(result.files.get(`tools/${name}`).executable, name);
  const adapter = body(result, "docs/harness/t3-code.md");
  for (const term of ["review of Mistral work", "review of Gemini work", "`unavailable backup`", "`match`", "`reader`", "minor worker", "newest-<line>", "`thinking` for Mistral Vibe"]) assert.ok(adapter.includes(term), term);
  assert.ok(adapter.includes(`${resolve(paths.out)}/docs/harness/t3-team.md`));
});

test("the approved profile has every role setup keeps, and no role setup does not know", () => {
  const profile = readFileSync(new URL("../config/pstack-models.md", import.meta.url), "utf8");
  const setup = readFileSync(new URL("../adapter/skills/setup-pstack.md", import.meta.url), "utf8");
  const lines = profile.split("\n").filter((line) => line && !line.startsWith("#"));
  const names = lines.flatMap((line) => line.match(/^([a-z-]+) = [\w-]+\/[\w.-]+(?: \(smaller\))?$/)?.[1] ?? []);
  const roles = lines.filter((line) => !line.includes(" = "));
  const saved = roles.map((line) => line.split(":")[0]);
  assert.equal(names.length + roles.length, lines.length);
  assert.equal(new Set(names).size, names.length);
  for (const line of roles) for (const entry of line.split(": ")[1].split(", ")) {
    const [name, effort] = entry.split(" ");
    assert.ok(names.includes(name), `${line}: ${name} is not a model name`);
    assert.ok(["low", "medium", "high", "match"].includes(effort), line);
  }
  const known = [...setup.matchAll(/^ {3}- `([^`]+)`$/gm)].map(([, role]) => role);
  assert.deepEqual([...saved].sort(), [...known].sort());
});

test("orchestrate ships its templates, and only it may launch top-level threads", () => {
  const paths = scratch();
  const result = build({ upstream: fixture(), ...paths });
  const skill = body(result, "skills/orchestrate/SKILL.md");
  const launcher = body(result, "launchers/pstack-orchestrate/SKILL.md");
  assert.match(launcher, /^disable-model-invocation: true$/m);
  assert.ok(skill.includes(resolve(paths.models)));
  const links = [...skill.matchAll(/\]\((references\/[a-z-]+\.md)(?:#([a-z-]+))?\)/g)];
  assert.ok(links.length > 0);
  for (const [, file, anchor] of links) {
    const headings = [...body(result, `skills/orchestrate/${file}`).matchAll(/^## (.+)$/gm)].map(([, title]) => title.toLowerCase().replaceAll(" ", "-"));
    if (anchor) assert.ok(headings.includes(anchor), `${file}#${anchor}`);
  }
  assert.ok(body(result, "skills/orchestrate/references/briefs.md").includes(`${resolve(paths.out)}/skills/orchestrate/SKILL.md`));
  const adapter = body(result, "docs/harness/t3-code.md");
  assert.ok(adapter.includes(`${resolve(paths.out)}/skills/orchestrate/SKILL.md`));
  const launches = [...result.files].filter(([path, entry]) => path.startsWith("skills/") && entry.bytes.includes("t3_thread_launch")).map(([path]) => path);
  assert.deepEqual(launches, ["skills/orchestrate/SKILL.md"]);
});

const template = (name) => readFileSync(new URL(`../adapter/skills/${name}`, import.meta.url), "utf8");

test("discuss sends research out before approval and caps no plan", () => {
  const discuss = template("discuss.md");
  assert.doesNotMatch(discuss, /two pages|no work is delegated/);
  assert.match(discuss, /\*\*Research before the plans\.\*\*/);
  assert.ok(discuss.indexOf("Write your own plan first") < discuss.indexOf("start every delegate seat"));
});

test("orchestrate names every lead.mjs command it needs, and each exists", () => {
  const help = execFileSync(process.execPath, [fileURLToPath(new URL("../adapter/tools/lead.mjs", import.meta.url)), "--help"], { encoding: "utf8" });
  const known = new Set([...help.matchAll(/^ *(?:lead\.mjs )?([a-z]+)\b/gm)].map(([, name]) => name));
  const text = template("orchestrate.md") + template("discuss.md");
  const used = new Set([...text.matchAll(/lead\.mjs ([a-z]+)\b/g)].map(([, name]) => name).filter((name) => name !== "check" || text.includes("lead.mjs check <")));
  for (const name of used) assert.ok(known.has(name), `lead.mjs ${name} is not in --help`);
  for (const name of ["start", "discuss", "check", "approve", "branch", "launched", "scope", "merge", "joined", "status", "stop", "allow"]) assert.ok(used.has(name), `the skills never name lead.mjs ${name}`);
  assert.ok(template("orchestrate.md").split("\n").length <= 161);
});

test("the state template keeps the user's orders, and a Gemini reviewer reads by commit", () => {
  const briefs = template("orchestrate/references/briefs.md");
  const state = briefs.slice(briefs.indexOf("## State file"), briefs.indexOf("## Launch message"));
  assert.ok(state.indexOf("How the user wants this done") < state.indexOf("| NN |"));
  assert.match(state, /How the user wants this done/);
  assert.match(briefs, /open no project file from disk/);
});

test("discuss is added with a manual-only launcher, and an upstream skill of that name is refused", () => {
  const paths = scratch();
  const upstream = fixture();
  const result = build({ upstream, ...paths });
  const skill = body(result, "skills/discuss/SKILL.md");
  assert.doesNotMatch(skill, /\{\{/);
  assert.ok(skill.includes(resolve(paths.models)));
  const launcher = body(result, "launchers/pstack-discuss/SKILL.md");
  assert.match(launcher, /^disable-model-invocation: true$/m);
  assert.ok(launcher.includes(`${resolve(paths.out)}/skills/discuss/SKILL.md`));
  assert.ok(result.files.has("launchers/pstack-discuss/agents/openai.yaml"));
  assert.ok(body(result, "docs/harness/t3-team.md").includes(`${resolve(paths.out)}/skills/discuss/SKILL.md`));
  assert.match(body(result, "MAPPING.md"), /\| `discuss` \| `\$pstack-discuss` \| none \| Added by pstack-t3/);

  put(upstream, "pstack/skills/discuss/SKILL.md", "---\nname: discuss\ndescription: Theirs.\n---\n\n# Discuss\n");
  assert.deepEqual(build({ upstream, ...paths }).problems, ["upstream now ships skills/discuss, which pstack-t3 adds"]);
});

test("paths under the home directory are written from ~ and the username never appears", () => {
  assert.equal(tilde("/home/me/.agents/x", "/home/me"), "~/.agents/x");
  assert.equal(tilde("/home/meg/x", "/home/me"), "/home/meg/x");
  const home = homedir();
  const result = build({ upstream: fixture(), out: join(home, ".agents/pstack-t3"), models: join(home, ".agents/pstack-models.md") });
  assert.ok(body(result, "launchers/pstack-alpha/SKILL.md").includes("`~/.agents/pstack-t3/skills/alpha/SKILL.md`"));
  for (const [path, entry] of result.files) assert.ok(!entry.bytes.includes(`${home}/`), path);
});

test("install links follow the checkout, replace only our own copy, and refuse anything else", () => {
  const paths = scratch();
  const tree = join(paths.dir, "generated");
  const profile = join(paths.dir, "profile.md");
  write(build({ upstream: fixture(), ...paths }).files, tree);
  writeFileSync(profile, "role: one\n");
  const install = () => linkInstall({ tree, profile, out: paths.out, models: paths.models });

  assert.equal(install().created.length, 2);
  assert.equal(install().kept.length, 2);
  writeFileSync(join(tree, "skills/beta/SKILL.md"), "updated\n");
  assert.equal(readFileSync(join(paths.out, "skills/beta/SKILL.md"), "utf8"), "updated\n");

  rmSync(paths.out);
  write(build({ upstream: fixture(), ...paths }).files, paths.out);
  rmSync(paths.models);
  writeFileSync(paths.models, "role: one\n");
  assert.equal(install().created.length, 2, "an old generated copy and an identical profile become links");
  assert.equal(readFileSync(join(tree, "skills/beta/SKILL.md"), "utf8"), "updated\n", "the checkout is untouched");

  rmSync(paths.out);
  rmSync(paths.models);
  put(paths.out, "precious.txt", "keep\n");
  writeFileSync(paths.models, "role: mine\n");
  assert.deepEqual(install().refused, [paths.out, paths.models]);
  assert.equal(readFileSync(join(paths.out, "precious.txt"), "utf8"), "keep\n");
  assert.equal(readFileSync(paths.models, "utf8"), "role: mine\n");
  assert.equal(readFileSync(profile, "utf8"), "role: one\n");

  rmSync(paths.models);
  symlinkSync(join(paths.dir, "gone"), paths.models);
  install();
  assert.equal(readlinkSync(paths.models), profile, "a broken link is replaced");
});

test("a temporary Git worktree is recognized, the main checkout is not", () => {
  const { dir } = scratch();
  const main = join(dir, "main");
  const git = (...args) => execFileSync("git", ["-C", main, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { stdio: "ignore" });
  mkdirSync(main);
  git("init");
  git("commit", "--allow-empty", "-m", "x");
  git("worktree", "add", join(dir, "wt"));
  assert.equal(inLinkedWorktree(main), false);
  assert.equal(inLinkedWorktree(join(dir, "wt")), true);
  assert.equal(inLinkedWorktree(dir), false);
});
