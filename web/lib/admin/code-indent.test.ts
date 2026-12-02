import { describe, expect, it } from "vitest";

import {
  applyEdits,
  indentUnit,
  lineEdits,
  newlineIndent,
} from "./code-indent";

describe("indentUnit", () => {
  it.each<[string, string, string | null, string]>([
    ["tabs already in the code", "func f() {\n\treturn\n}", null, "\t"],
    ["tabs win over spaces", "a\n  b\n\tc", "python", "\t"],
    ["two-space code", "a:\n  b:\n    c: 1", "yaml", "  "],
    ["four-space code", "def f():\n    return 1", "python", "    "],
    ["only deep lines: still four", "x\n        deep", null, "    "],
    ["empty Go block", "", "go", "\t"],
    ["unindented Makefile", "build:", "makefile", "\t"],
    ["empty block, other language", "", "sql", "    "],
    ["empty block, no language", "", null, "    "],
  ])("%s", (_, code, language, want) => {
    expect(indentUnit(code, language)).toBe(want);
  });
});

// Offsets are into the code block's text; "|" marks them in these cases.
function run(marked: string, unit: string, direction: "in" | "out"): string {
  const from = marked.indexOf("|");
  const rest = marked.slice(0, from) + marked.slice(from + 1);
  const second = rest.indexOf("|");
  const to = second === -1 ? from : second;
  const code = second === -1 ? rest : rest.slice(0, to) + rest.slice(to + 1);
  return applyEdits(code, lineEdits(code, from, to, unit, direction));
}

describe("lineEdits", () => {
  it.each<[string, string, string, "in" | "out", string]>([
    ["indents at the cursor", "a|b", "\t", "in", "a\tb"],
    [
      "indents every selected line from its start",
      "o|ne\ntwo\nthr|ee",
      "  ",
      "in",
      "  one\n  two\n  three",
    ],
    [
      "leaves a line the selection only reaches the start of",
      "|one\n|two",
      "\t",
      "in",
      "\tone\ntwo",
    ],
    ["outdents the cursor's line", "\t\tre|turn", "\t", "out", "\treturn"],
    [
      "outdents up to one unit of spaces",
      "|      a\n  b\nc|",
      "    ",
      "out",
      "  a\nb\nc",
    ],
    ["outdents a tab when the unit is spaces", "\t|x", "  ", "out", "x"],
    [
      "outdents four spaces when the unit is a tab",
      "     |x",
      "\t",
      "out",
      " x",
    ],
  ])("%s", (_, marked, unit, direction, want) => {
    expect(run(marked, unit, direction)).toBe(want);
  });
});

describe("newlineIndent", () => {
  it.each<[string, string, number, string]>([
    ["copies the line's indentation", "\tif x {", 7, "\t"],
    ["only the line the cursor is on", "a\n    b\nc", 7, "    "],
    ["nothing on an unindented line", "a\n    b\nc", 9, ""],
    ["no more than is before the cursor", "        x", 2, "  "],
  ])("%s", (_, code, pos, want) => {
    expect(newlineIndent(code, pos)).toBe(want);
  });
});
