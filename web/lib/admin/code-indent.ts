import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

// Tab, Shift+Tab and Enter inside a code block indent the code the way a
// code editor does, instead of moving focus out of the editor. Escape then
// Tab still leaves, so a keyboard user is never stuck in the body. The rules
// are plain functions over the block's text, so they're tested without a
// browser; the extension only applies them.

// Languages whose code is indented with tabs (gofmt, make).
const TAB_LANGUAGES = new Set(["go", "golang", "make", "makefile"]);

// The indent one Tab adds: whatever the block already uses, else a tab for
// Go and Makefiles and four spaces for the rest. Spaces are two only when
// the shallowest indented line uses two; odd or deep indents mean four.
export function indentUnit(code: string, language: string | null): string {
  const lines = code.split("\n");
  if (lines.some((line) => line.startsWith("\t"))) {
    return "\t";
  }
  const widths = lines
    .map((line) => /^ */.exec(line)![0].length)
    .filter((width) => width > 0);
  if (widths.length > 0) {
    return Math.min(...widths) === 2 ? "  " : "    ";
  }
  return TAB_LANGUAGES.has(language?.toLowerCase() ?? "") ? "\t" : "    ";
}

// One change to the block's text, at an offset into it.
export type Edit = { at: number; remove: number; insert: string };

export function applyEdits(code: string, edits: Edit[]): string {
  // Edits come in ascending order; applying from the end keeps offsets valid.
  return [...edits]
    .reverse()
    .reduce(
      (text, { at, remove, insert }) =>
        text.slice(0, at) + insert + text.slice(at + remove),
      code,
    );
}

// The edits Tab ("in") or Shift+Tab ("out") makes for a selection from
// `from` to `to` (offsets into the block's text). Tab with no selection
// inserts one unit at the cursor; otherwise each line the selection covers
// changes at its start. A selection ending at the very start of a line
// doesn't cover that line.
export function lineEdits(
  code: string,
  from: number,
  to: number,
  unit: string,
  direction: "in" | "out",
): Edit[] {
  if (direction === "in" && from === to) {
    return [{ at: from, remove: 0, insert: unit }];
  }
  const last = to > from && code[to - 1] === "\n" ? to - 1 : to;
  const edits: Edit[] = [];
  let start = code.lastIndexOf("\n", from - 1) + 1;
  while (start <= last) {
    if (direction === "in") {
      edits.push({ at: start, remove: 0, insert: unit });
    } else {
      const remove = outdentWidth(code.slice(start), unit);
      if (remove > 0) {
        edits.push({ at: start, remove, insert: "" });
      }
    }
    const end = code.indexOf("\n", start);
    if (end === -1) {
      break;
    }
    start = end + 1;
  }
  return edits;
}

// How much one Shift+Tab takes off the start of a line: a leading tab, or
// up to a unit's width of spaces (four for a tab unit).
function outdentWidth(line: string, unit: string): number {
  if (line.startsWith("\t")) {
    return 1;
  }
  const spaces = /^ */.exec(line)![0].length;
  return Math.min(spaces, unit === "\t" ? 4 : unit.length);
}

// The indentation Enter carries to the new line: the cursor's line's
// leading whitespace, up to the cursor.
export function newlineIndent(code: string, pos: number): string {
  const start = code.lastIndexOf("\n", pos - 1) + 1;
  return /^[ \t]*/.exec(code.slice(start, pos))![0];
}

const key = new PluginKey<{ escaped: boolean }>("codeIndent");

// Whether the selection is inside one code block, and the key is plain
// (no Alt, Ctrl or Meta, whose combinations stay the browser's).
function inCodeBlock(view: EditorView, event: KeyboardEvent): boolean {
  const { $from, $to } = view.state.selection;
  return (
    $from.parent.type.name === "codeBlock" &&
    $to.parent === $from.parent &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey
  );
}

// Runs before every keymap. Escape in a code block arms the way out; the
// next key disarms it, and if that key is Tab, returning true here stops
// ProseMirror from passing it to any keymap (a list item's Tab would nest
// the item) without preventing the browser's own Tab, which moves focus on.
function escapeThenTab(view: EditorView, event: KeyboardEvent): boolean {
  const escaped = key.getState(view.state)?.escaped ?? false;
  if (event.key === "Escape") {
    const arm = inCodeBlock(view, event);
    if (arm !== escaped) {
      view.dispatch(view.state.tr.setMeta(key, { escaped: arm }));
    }
    return false;
  }
  if (!escaped) {
    return false;
  }
  view.dispatch(view.state.tr.setMeta(key, { escaped: false }));
  return event.key === "Tab";
}

function handleKeyDown(view: EditorView, event: KeyboardEvent): boolean {
  if (!inCodeBlock(view, event)) {
    return false;
  }
  const { state } = view;
  const { $from, from, to } = state.selection;
  const block = $from.parent;

  const code = block.textContent;
  const start = $from.start();
  if (event.key === "Tab") {
    const unit = indentUnit(code, block.attrs.language ?? null);
    const edits = lineEdits(
      code,
      from - start,
      to - start,
      unit,
      event.shiftKey ? "out" : "in",
    );
    const tr = state.tr;
    for (const { at, remove, insert } of [...edits].reverse()) {
      tr.replaceWith(
        start + at,
        start + at + remove,
        insert ? state.schema.text(insert) : [],
      );
    }
    view.dispatch(tr.scrollIntoView());
    // Taken even when nothing changed, so focus stays in the code.
    return true;
  }
  if (event.key === "Enter" && !event.shiftKey) {
    const indent = newlineIndent(code, from - start);
    if (indent === "") {
      // Left to the code block's own Enter, which leaves the block on a
      // third Enter at its end.
      return false;
    }
    const tr = state.tr.replaceWith(from, to, state.schema.text("\n" + indent));
    tr.setSelection(TextSelection.create(tr.doc, from + 1 + indent.length));
    view.dispatch(tr.scrollIntoView());
    return true;
  }
  return false;
}

export const CodeIndent = Extension.create({
  name: "codeIndent",
  // Ahead of the list and code block keymaps, which also take Tab and Enter.
  priority: 1000,
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key,
        state: {
          init: () => ({ escaped: false }),
          apply: (tr, value) => tr.getMeta(key) ?? value,
        },
        props: { handleDOMEvents: { keydown: escapeThenTab }, handleKeyDown },
      }),
    ];
  },
});
