import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";

const base = process.argv[2];
if (!base) {
  console.error("uso: node apps/web/src/kw/check-regions.mjs <base-do-t3>");
  process.exit(2);
}

const git = (...args) =>
  NodeChildProcess.execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
const root = git("rev-parse", "--show-toplevel").trim();
process.chdir(root);
const OPEN = /#region kw:([a-z0-9-]+)/;
const CLOSE = /#endregion kw:([a-z0-9-]+)/;
const problems = [];

const regionLinesOf = (file, text) => {
  const inside = new Set();
  const stack = [];
  text.split("\n").forEach((line, index) => {
    const lineNumber = index + 1;
    const open = line.match(OPEN);
    const close = line.match(CLOSE);
    if (open) stack.push({ name: open[1], lineNumber });
    if (stack.length > 0) inside.add(lineNumber);
    if (close) {
      const top = stack.pop();
      if (!top || top.name !== close[1]) {
        problems.push(`${file}:${lineNumber} fecha kw:${close[1]} sem abertura correspondente`);
      }
    }
  });
  for (const left of stack)
    problems.push(`${file}:${left.lineNumber} kw:${left.name} sem #endregion`);
  return inside;
};

const changed = git("diff", "--name-only", "--diff-filter=AM", base, "--", ".")
  .split("\n")
  .filter((file) => file.length > 0 && !file.startsWith("apps/web/src/kw/"));

for (const file of changed) {
  const text = NodeFS.readFileSync(`${root}/${file}`, "utf8");
  const inside = regionLinesOf(file, text);
  const diff = git("diff", "-U0", base, "--", file);
  let newLine = 0;
  for (const line of diff.split("\n")) {
    const hunk = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (hunk) {
      newLine = Number(hunk[1]);
      const added = hunk[2] === undefined ? 1 : Number(hunk[2]);
      if (added === 0 && !inside.has(newLine) && !inside.has(newLine + 1)) {
        problems.push(`${file}:${newLine} linha removida do T3 fora de região kw`);
      }
      continue;
    }
    if (line.startsWith("+") && !line.startsWith("+++")) {
      if (line.trim() !== "+" && !inside.has(newLine))
        problems.push(`${file}:${newLine} linha do fork fora de região kw`);
      newLine += 1;
    }
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`ok: ${changed.length} arquivos do T3 tocados, todas as mudanças dentro de regiões kw`);
