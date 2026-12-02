import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";

import { editorExtensions } from "./editor-extensions";

// These check the extension setup: that each toolbar feature comes out as
// the markdown goldmark renders (GFM tables, fenced code with its language),
// not that every possible document round-trips unchanged.

let editor: Editor | undefined;

afterEach(() => {
  editor?.destroy();
  editor = undefined;
});

function load(markdown: string): Editor {
  editor = new Editor({
    extensions: editorExtensions(),
    content: markdown,
    contentType: "markdown",
  });
  return editor;
}

// Selects the whole paragraph "text" and applies a toolbar command.
function apply(command: (e: Editor) => void): string {
  const e = load("text");
  e.commands.selectAll();
  command(e);
  return e.getMarkdown().trim();
}

describe("toolbar markdown", () => {
  it.each<[string, (e: Editor) => void, string]>([
    ["bold", (e) => e.commands.toggleBold(), "**text**"],
    ["italic", (e) => e.commands.toggleItalic(), "*text*"],
    ["strikethrough", (e) => e.commands.toggleStrike(), "~~text~~"],
    ["inline code", (e) => e.commands.toggleCode(), "`text`"],
    ["heading 2", (e) => e.commands.toggleHeading({ level: 2 }), "## text"],
    ["heading 3", (e) => e.commands.toggleHeading({ level: 3 }), "### text"],
    ["heading 4", (e) => e.commands.setHeading({ level: 4 }), "#### text"],
    ["bullet list", (e) => e.commands.toggleBulletList(), "- text"],
    ["ordered list", (e) => e.commands.toggleOrderedList(), "1. text"],
    ["quote", (e) => e.commands.toggleBlockquote(), "> text"],
    [
      "link",
      (e) => e.commands.setLink({ href: "https://example.com" }),
      "[text](https://example.com)",
    ],
    [
      "code block with a language",
      (e) => e.commands.toggleCodeBlock({ language: "go" }),
      "```go\ntext\n```",
    ],
  ])("writes %s", (_, command, want) => {
    expect(apply(command)).toBe(want);
  });

  it("writes a divider", () => {
    const e = load("above");
    e.commands.focus("end");
    e.commands.setHorizontalRule();
    expect(e.getMarkdown().trim()).toMatch(/^above\n\n---/);
  });

  it("clears inline formatting back to plain text", () => {
    const e = load("**~~`text`~~** and [a link](https://example.com)");
    e.commands.selectAll();
    e.commands.unsetAllMarks();
    expect(e.getMarkdown().trim()).toBe("text and a link");
  });

  it("writes an image", () => {
    const e = load("");
    e.commands.setImage({
      src: "http://s3.test/blog/images/abc.png",
      alt: "query plan",
    });

    expect(e.getMarkdown().trim()).toBe(
      "![query plan](http://s3.test/blog/images/abc.png)",
    );
  });

  it("keeps alt text with brackets and parentheses through markdown", () => {
    const e = load("");
    e.commands.setImage({
      src: "http://s3.test/blog/images/abc.png",
      alt: "plan [v2] (draft)",
    });

    const again = load(e.getMarkdown());
    expect(again.getJSON().content?.[0]).toMatchObject({
      type: "image",
      attrs: { alt: "plan [v2] (draft)" },
    });
  });

  it("writes a table as GFM", () => {
    const e = load("");
    e.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: true });

    const lines = e.getMarkdown().trim().split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(/^\|\s*-{3,}\s*\|\s*-{3,}\s*\|$/);
  });

  it("has no underline, which markdown can't express", () => {
    const e = load("text");

    expect(e.extensionManager.extensions.map((x) => x.name)).not.toContain(
      "underline",
    );
  });
});

describe("loading markdown", () => {
  const post = [
    "## Heading",
    "",
    "Some **bold**, *italic*, ~~struck~~ and `code`, with a [link](https://example.com).",
    "",
    "- one",
    "  - nested",
    "",
    "1. first",
    "",
    "> quoted",
    "",
    "```sql",
    "SELECT 1;",
    "```",
    "",
    "![alt](http://s3.test/blog/images/abc.png)",
  ].join("\n");

  it("writes back what it loaded", () => {
    expect(load(post).getMarkdown().trim()).toBe(post);
  });

  it("keeps a code block's language and contents verbatim", () => {
    const code = "```go\nif a < b && c > d {\n\treturn *p\n}\n```";

    expect(load(code).getMarkdown().trim()).toBe(code);
  });
});

// Fires a real keydown at the editor, so it goes through every handler and
// keymap as typing does; returns whether one of them stopped the browser's
// own action (for Tab, moving focus to the next field).
function press(e: Editor, key: string, shiftKey = false): boolean {
  const event = new KeyboardEvent("keydown", {
    key,
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
  e.view.dom.dispatchEvent(event);
  return event.defaultPrevented;
}

// The code block's text starts at position 1, so offset n is position n + 1.
function codeAt(markdown: string, offset: number, end = offset): Editor {
  const e = load(markdown);
  e.commands.setTextSelection({ from: offset + 1, to: end + 1 });
  return e;
}

describe("code block keys", () => {
  it("indents with Tab, in the block's own unit, instead of leaving", () => {
    const e = codeAt("```go\nfunc f() {\n```", 10);

    expect(press(e, "Enter")).toBe(true);
    expect(press(e, "Tab")).toBe(true);
    e.commands.insertContent("return");

    expect(e.getMarkdown().trim()).toBe("```go\nfunc f() {\n\treturn\n```");
  });

  it("keeps the line's indentation on Enter", () => {
    const e = codeAt("```python\ndef f():\n    x = 1\n```", 18);

    press(e, "Enter");
    e.commands.insertContent("y = 2");

    expect(e.getMarkdown().trim()).toBe(
      "```python\ndef f():\n    x = 1\n    y = 2\n```",
    );
  });

  it("indents and outdents selected lines, keeping them selected", () => {
    const e = codeAt("```sql\nSELECT a\nFROM t\n```", 0, 15);

    press(e, "Tab");
    press(e, "Tab");
    press(e, "Tab", true);

    expect(e.getMarkdown().trim()).toBe(
      "```sql\n    SELECT a\n    FROM t\n```",
    );
  });

  it("lets Tab leave the block after Escape, for keyboard users", () => {
    const e = codeAt("```go\nx\n```", 1);

    press(e, "Escape");
    expect(press(e, "Tab")).toBe(false);
    // Only the one Tab right after Escape.
    expect(press(e, "Tab")).toBe(true);
  });

  it("lets Tab leave after Escape inside a list item that could nest", () => {
    const markdown = "- one\n- two\n\n  ```go\n  x\n  ```";
    const e = load(markdown);
    let code = 0;
    e.state.doc.descendants((node, pos) => {
      if (node.type.name === "codeBlock") {
        code = pos;
      }
    });
    e.commands.setTextSelection(code + 2);
    const before = e.getMarkdown();

    press(e, "Escape");
    expect(press(e, "Tab")).toBe(false);
    // The list's own Tab didn't nest the item either.
    expect(e.getMarkdown()).toBe(before);
  });

  it("leaves Tab alone outside a code block", () => {
    const e = load("text");
    e.commands.setTextSelection(2);

    expect(press(e, "Tab")).toBe(false);
    expect(e.getMarkdown().trim()).toBe("text");
  });

  it("still leaves the block on a third Enter at its end", () => {
    const e = codeAt("```go\nx\n```", 1);

    press(e, "Enter");
    press(e, "Enter");
    press(e, "Enter");
    e.commands.insertContent("After");

    expect(e.getMarkdown().trim()).toBe("```go\nx\n```\n\nAfter");
  });
});
