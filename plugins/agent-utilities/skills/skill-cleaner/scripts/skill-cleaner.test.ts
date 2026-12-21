import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  compactDescription,
  configState,
  discoverRoots,
  parseLiveSkills,
  parseLiveSkillsPrompt,
  plainLogSkillReads,
  referencedSkillPaths,
  skillBudget,
  usageEvidence,
} from "./skill-cleaner.ts";

test("limits root discovery to explicitly supplied roots", (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-cleaner-root-"));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "demo"));

  assert.deepEqual(discoverRoots([root], true), [root]);
});

test("parses Codex skill roots and model-visible lines", () => {
  const raw = JSON.stringify([
    {
      role: "developer",
      content: [{
        type: "input_text",
        text: `<skills_instructions>
## Skills
### Skill roots
- \`r0\` = \`/tmp/skills\`
### Available skills
- demo: Demo work. (file: r0/demo/SKILL.md)
### How to use skills
</skills_instructions>`,
      }],
    },
  ]);

  const parsed = parseLiveSkillsPrompt(raw);
  assert.equal(parsed.omitted, null);
  assert.equal(parsed.roots.get("r0"), "/tmp/skills");
  assert.deepEqual(parsed.skillLines, [
    "- demo: Demo work. (file: r0/demo/SKILL.md)",
  ]);
});

test("resolves mixed compact and file rows and charges only visible descriptions", (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-cleaner-preview-"));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const rows = [
    "- tools:demo [r10]",
    "- plain [r10]: A café",
    "- tools:old: (file: r10/old/SKILL.md)",
    "- legacy: Short (file: r10/legacy/SKILL.md)",
  ];
  for (const name of ["demo", "plain", "old", "legacy"]) {
    fs.mkdirSync(path.join(root, name));
    fs.writeFileSync(path.join(root, name, "SKILL.md"), "---\ndescription: Longer source description\n---\nBody");
  }
  const prompt = parseLiveSkillsPrompt(JSON.stringify([
    ["<skills_instructions>", "### Skill roots", `- \`r10\` = \`${root}\``, "### Available skills",
      ...rows, "- unknown [r99]", "- ../demo [r10]",
      "- 12 additional skills omitted from this bounded skills list.", "</skills_instructions>", "- plain [r10]"].join("\n"),
  ]));
  assert.equal(prompt.skillLines.length, 6);
  assert.equal(prompt.omitted, 12);
  const skills = parseLiveSkills(prompt);
  assert.deepEqual(skills.map(s => s.name), ["tools:demo", "plain", "tools:old", "legacy"]);
  assert.equal(skills[0]!.path, path.join(root, "demo", "SKILL.md"));
  assert.equal(skills[0]!.description, "Longer source description");
  assert.deepEqual(skills.map(s => s.promptDescription), ["", "A café", "", "Short"]);
  assert.equal(skillBudget(skills).unbudgetedFullTokens,
    rows.reduce((sum, row) => sum + Math.ceil(Buffer.byteLength(row + "\n") / 4), 0));
});

test("reads user model and capped skill limits without taking profile settings", (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-cleaner-settings-"));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "config.toml");
  fs.writeFileSync(file, 'model = "test"\n[skills]\nmax_context_tokens = +6_500 # ceiling\n[profiles.dev]\nmodel = "other"');
  const settings = configState(file);
  assert.equal(settings.model, "test");
  assert.equal(settings.maxTokens, 6500);
  fs.writeFileSync(file, "skills.max_context_tokens = 12_000");
  assert.equal(configState(file).maxTokens, 10000);
});

test("compacts prose into a readable trigger phrase", () => {
  const compact = compactDescription(
    "Use this skill when the user wants to inspect calendars, compare availability, review conflicts, and schedule a meeting with timezone-aware details.",
    90,
  );
  assert.equal(
    compact,
    "inspect calendars, compare availability, review conflicts, and schedule a meeting with...",
  );
  assert.ok(compact.length <= 90);
  assert.doesNotMatch(compact, /audit, clean, verify/);
});

test("extracts user evidence without counting developer prompt listings", () => {
  assert.deepEqual(
    usageEvidence({ session_id: "abc", text: "use $skill-cleaner", ts: 123 }),
    { userText: "use $skill-cleaner" },
  );
  assert.deepEqual(
    usageEvidence({
      type: "response_item",
      payload: {
        type: "function_call",
        arguments: "{\"cmd\":\"cat /tmp/skills/demo/SKILL.md\"}",
      },
    }),
    { callArgs: "{\"cmd\":\"cat /tmp/skills/demo/SKILL.md\"}" },
  );
  assert.deepEqual(
    usageEvidence({
      type: "response_item",
      payload: { type: "message", role: "developer", content: ["$skill-cleaner"] },
    }),
    {},
  );
});

test("resolves relative skill reads from function-call workdirs", () => {
  assert.deepEqual(
    referencedSkillPaths(JSON.stringify({
      cmd: "cat skills/demo/SKILL.md",
      workdir: "/tmp/repo",
    })),
    ["/tmp/repo/skills/demo/SKILL.md"],
  );
});

test("counts command-like plain-log reads but ignores rendered listings", () => {
  assert.deepEqual(
    plainLogSkillReads([
      "cat skills/demo/SKILL.md",
      "- other: description (file: /tmp/skills/other/SKILL.md)",
    ].join("\n")),
    ["demo"],
  );
});

test("the CLI uses the requested UTF-8 byte cost for full, minimum and truncated lines", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "skill-cost-"));
  t.after(() => fs.rmSync(home, {recursive: true, force: true}));
  const file = path.join(home, "SKILL.md");
  const description = "AB🍋".repeat(12);
  fs.writeFileSync(file, `---\nname: example\ndescription: "${description}"\n---\n`);
  const lineCost = (value: string) =>
    Math.ceil(Buffer.byteLength(`- example:${value ? " " + value : ""} (file: ${file})\n`) / 2);
  const minimum = lineCost("");
  const budget = minimum + 5;
  const report = JSON.parse(execFileSync(process.execPath, [
    fileURLToPath(new URL("./skill-cleaner.ts", import.meta.url)),
    "--root-only", "--root", home, "--no-logs", "--json", "--chars-per-token", "2",
    "--budget-percent", "100", "--context-tokens", String(budget),
  ], { encoding: "utf8", env: { HOME: home, PATH: process.env.PATH } }));
  assert.equal(report.budget.minimumTokens, minimum);
  assert.equal(report.budget.unbudgetedFullTokens, lineCost(description));
  const prefix = [...description].slice(0, [...description].length - report.budget.truncatedDescriptionChars);
  assert.equal(report.budget.budgetedTokens, lineCost(prefix.join("")));
  assert.ok(report.budget.budgetedTokens <= budget);
  assert.ok(lineCost([...description].slice(0, prefix.length + 1).join("")) > budget);
});

test("budgets live previews by the visible description length", (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "skill-cleaner-live-length-"));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = "Longer source description that the preview shortens";
  fs.mkdirSync(path.join(root, "demo"));
  fs.writeFileSync(path.join(root, "demo", "SKILL.md"), `---\ndescription: ${source}\n---\nBody`);
  const prompt = parseLiveSkillsPrompt(JSON.stringify([
    ["<skills_instructions>", "### Skill roots", `- \`r10\` = \`${root}\``, "### Available skills",
      "- demo [r10]: Short", "</skills_instructions>"].join("\n"),
  ]));
  const skills = parseLiveSkills(prompt);
  assert.equal(skills.length, 1);
  assert.equal(skills[0]!.promptDescription, "Short");
  assert.equal(skills[0]!.descChars, [...source].length);
  // Leave a budget between the minimum lines and the full visible descriptions so truncation happens.
  const overhead = skillBudget([]).budgetTokens;
  const budget = skillBudget(skills, overhead);
  assert.ok(budget.truncatedDescriptionCount > 0);
  const visible = skillBudget(skills.map(skill => ({ ...skill, description: "Short", descChars: 5 })), overhead);
  assert.deepEqual(budget, visible);
});
