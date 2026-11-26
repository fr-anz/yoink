// Single source of truth for CI and pre-commit: `bun check` runs this file.
// All steps run in parallel; every failure is reported (not just the first),
// each with the exact command to fix it, so agents can resolve issues in one pass.

const ci = Boolean(process.env.GITHUB_ACTIONS);

type Step = { name: string; cmd: string[]; fix: string };

const steps: Step[] = [
  { name: "format", cmd: ["oxfmt", "--check"], fix: "bun run fmt" },
  {
    name: "lint",
    cmd: ["oxlint", "--deny-warnings", `--format=${ci ? "github" : "agent"}`],
    fix: "bun run lint --fix  (remaining issues must be fixed by hand)",
  },
  {
    name: "typecheck",
    cmd: ["bun", "check", "--no-script", "--no-pretty"],
    fix: "fix the TS errors above by hand",
  },
  {
    name: "test",
    cmd: ["bun", "test", "--pass-with-no-tests", "--only-failures"],
    fix: "fix the failing tests above (rerun one file: bun test <path>)",
  },
];

const started = performance.now();

const results = await Promise.all(
  steps.map(async (step) => {
    const t = performance.now();
    const proc = Bun.spawn(step.cmd, {
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, FORCE_COLOR: "0" },
    });
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return Object.assign(step, {
      ok: code === 0,
      output: `${out}${err}`.trim(),
      ms: Math.round(performance.now() - t),
    });
  }),
);

const failed = results.filter((r) => !r.ok);

for (const r of failed) {
  console.log(`\n✗ ${r.name} failed  ($ ${r.cmd.join(" ")})\n${r.output}\n→ fix: ${r.fix}`);
}

console.log(
  `\n${results.map((r) => `${r.ok ? "✓" : "✗"} ${r.name} (${r.ms}ms)`).join("  ")}  — ${Math.round(performance.now() - started)}ms`,
);
console.log(
  failed.length ? `CHECK FAILED: ${failed.map((r) => r.name).join(", ")}` : "CHECK PASSED",
);

if (process.env.GITHUB_STEP_SUMMARY && failed.length) {
  const md = failed
    .map((r) => `### ✗ ${r.name}\n\nFix: \`${r.fix}\`\n\n\`\`\`\n${r.output}\n\`\`\``)
    .join("\n\n");
  await Bun.write(process.env.GITHUB_STEP_SUMMARY, `## bun check failed\n\n${md}\n`);
}

process.exit(failed.length ? 1 : 0);
