import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { Activity, useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { Editor } from "@/components/admin/editor";
import type { UploadResult } from "@/lib/admin/upload";

function png(name = "query-plan.png"): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type: "image/png" });
}

async function setup(
  initialMarkdown = "text",
  upload: (file: File) => Promise<UploadResult> = async () => ({
    ok: true,
    url: "http://s3.test/blog/images/abc.png",
  }),
) {
  const markdown = { current: initialMarkdown };
  const onChange = vi.fn((value: string) => {
    markdown.current = value;
  });
  render(<Editor markdown={markdown} onChange={onChange} upload={upload} />);
  // The editor mounts after the first render (immediatelyRender: false).
  const body = await screen.findByRole("textbox", { name: "Body" });
  return { onChange, upload, body };
}

// Opens a toolbar menu and clicks one of its items.
function choose(menu: string, item: string) {
  fireEvent.click(screen.getByRole("button", { name: menu }));
  const menuEl = screen.getByRole("menu", { name: menu });
  // Items are menuitem, menuitemradio or menuitemcheckbox; each is labelled.
  fireEvent.click(within(menuEl).getByLabelText(item));
}

function lastMarkdown(onChange: ReturnType<typeof vi.fn>): string {
  return String(onChange.mock.calls.at(-1)?.[0]).trim();
}

function Hideable({
  markdown,
  onChange,
}: {
  markdown: { current: string };
  onChange: (value: string) => void;
}) {
  const [mode, setMode] = useState<"visible" | "hidden">("visible");
  return (
    <>
      <button type="button" onClick={() => setMode("hidden")}>
        Hide
      </button>
      <button type="button" onClick={() => setMode("visible")}>
        Show
      </button>
      <Activity mode={mode}>
        <Editor
          markdown={markdown}
          onChange={onChange}
          upload={async () => ({ ok: true, url: "http://s3.test/x.png" })}
        />
      </Activity>
    </>
  );
}

describe("Editor", () => {
  it("shows the loaded markdown", async () => {
    const { body } = await setup("## Plans\n\nSome **bold** text.");

    expect(body.querySelector("h2")?.textContent).toBe("Plans");
    expect(body.querySelector("strong")?.textContent).toBe("bold");
  });

  it("reaches each toolbar feature from a button or a menu", async () => {
    await setup();

    for (const name of [
      "Bold",
      "Italic",
      "Inline code",
      "Bullet list",
      "Numbered list",
      "Link",
      "Image",
      "Undo",
      "Redo",
    ]) {
      expect(screen.getByRole("button", { name })).toBeDefined();
    }
    const menus: Record<string, string[]> = {
      "Text style": ["Normal text", "Heading 2", "Heading 3", "Heading 4"],
      "More formatting": ["Strikethrough", "Clear formatting"],
      Insert: ["Code block", "Table", "Quote", "Divider"],
    };
    for (const [menu, items] of Object.entries(menus)) {
      fireEvent.click(screen.getByRole("button", { name: menu }));
      const menuEl = screen.getByRole("menu", { name: menu });
      expect(
        [...menuEl.querySelectorAll("[role^=menuitem]")].map((item) =>
          item.getAttribute("aria-label"),
        ),
      ).toEqual(items);
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    }
    // Headings and inserts live in menus, not as buttons of their own.
    expect(screen.queryByRole("button", { name: "Heading 2" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Code block" })).toBeNull();
  });

  it("keeps edits when the route is hidden and shown again", async () => {
    const markdown = { current: "Hello" };
    const onChange = vi.fn((value: string) => {
      markdown.current = value;
    });
    render(<Hideable markdown={markdown} onChange={onChange} />);

    await screen.findByRole("textbox", { name: "Body" });
    choose("Text style", "Heading 2");
    expect(markdown.current.trim()).toBe("## Hello");

    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    // Tiptap destroys the instance on a timeout after effect cleanup.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    fireEvent.click(screen.getByRole("button", { name: "Show" }));

    const body = await screen.findByRole("textbox", { name: "Body" });
    expect(body.querySelector("h2")?.textContent).toBe("Hello");
  });

  it("reports markdown after a toolbar change", async () => {
    const { onChange } = await setup();

    fireEvent.click(screen.getByRole("button", { name: "Bullet list" }));

    expect(lastMarkdown(onChange)).toBe("- text");
    expect(
      screen
        .getByRole("button", { name: "Bullet list" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("sets the text style from one menu that shows the current style", async () => {
    const { onChange } = await setup();
    const textStyle = screen.getByRole("button", { name: "Text style" });
    expect(textStyle.textContent).toContain("Normal text");

    choose("Text style", "Heading 3");
    expect(lastMarkdown(onChange)).toBe("### text");
    expect(textStyle.textContent).toContain("Heading 3");

    fireEvent.click(textStyle);
    expect(
      screen
        .getByRole("menuitemradio", { name: "Heading 3" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Heading 4" }));
    expect(lastMarkdown(onChange)).toBe("#### text");

    choose("Text style", "Normal text");
    expect(lastMarkdown(onChange)).toBe("text");
    expect(textStyle.textContent).toContain("Normal text");
  });

  it("strikes through and clears formatting from the More formatting menu", async () => {
    const { onChange, body } = await setup("**text**");
    fireEvent.keyDown(body, { key: "a", ctrlKey: true });

    choose("More formatting", "Strikethrough");
    expect(lastMarkdown(onChange)).toBe("**~~text~~**");
    fireEvent.click(screen.getByRole("button", { name: "More formatting" }));
    expect(
      screen
        .getByRole("menuitemcheckbox", { name: "Strikethrough" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("menuitem", { name: "Clear formatting" }));

    expect(lastMarkdown(onChange)).toBe("text");
  });

  it("inserts a divider and a quote from the Insert menu", async () => {
    const { onChange } = await setup();

    choose("Insert", "Quote");
    expect(lastMarkdown(onChange)).toBe("> text");
    choose("Insert", "Quote");
    // At the cursor, which is at the start of the line.
    choose("Insert", "Divider");
    expect(lastMarkdown(onChange)).toBe("---\n\ntext");
  });

  it("keeps a toolbar press from taking focus", async () => {
    await setup();

    // fireEvent returns false when the handler calls preventDefault.
    expect(
      fireEvent.mouseDown(screen.getByRole("button", { name: "Bold" })),
    ).toBe(false);
  });

  it("gives a code block the published page's light colors", async () => {
    const { body } = await setup();

    expect(body.className).toContain("[--tw-prose-pre-bg:#f7f7f7]");
    expect(body.className).toContain("[--tw-prose-pre-code:rgba(0,0,0,0.8)]");
    expect(body.className).not.toContain("prose-invert");
  });

  it("sets a code block's language", async () => {
    const { onChange } = await setup();

    choose("Insert", "Code block");
    fireEvent.change(screen.getByRole("textbox", { name: "Code language" }), {
      target: { value: "go" },
    });

    expect(lastMarkdown(onChange)).toBe("```go\ntext\n```");
  });

  it("shows table controls inside a table", async () => {
    await setup("");

    expect(screen.queryByRole("button", { name: "Add row" })).toBeNull();
    choose("Insert", "Table");

    expect(screen.getByRole("button", { name: "Add row" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Delete table" })).toBeDefined();
  });

  it("uploads a chosen image and inserts it", async () => {
    const upload = vi.fn(async () => ({
      ok: true as const,
      url: "http://s3.test/blog/images/abc.png",
    }));
    const { onChange } = await setup("", upload);

    const file = png();
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Upload image"), {
        target: { files: [file] },
      });
    });

    expect(upload).toHaveBeenCalledExactlyOnceWith(file);
    await waitFor(() =>
      expect(lastMarkdown(onChange)).toBe(
        "![query plan](http://s3.test/blog/images/abc.png)",
      ),
    );
  });

  it("selects an uploaded image so its alt text can be edited", async () => {
    const { onChange } = await setup("");

    expect(screen.queryByRole("textbox", { name: "Alt text" })).toBeNull();
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Upload image"), {
        target: { files: [png()] },
      });
    });

    const alt = await screen.findByRole("textbox", { name: "Alt text" });
    expect(alt).toHaveProperty("value", "query plan");
    fireEvent.change(alt, {
      target: { value: "Query plan for the posts index" },
    });

    expect(lastMarkdown(onChange)).toBe(
      "![Query plan for the posts index](http://s3.test/blog/images/abc.png)",
    );
  });

  it("keeps the alt text field open while typing, among other content", async () => {
    const { onChange } = await setup("Before\n\nAfter");

    await act(async () => {
      fireEvent.change(screen.getByLabelText("Upload image"), {
        target: { files: [png()] },
      });
    });

    // One change per keystroke, as typing sends.
    for (const value of ["Q", "Qu", "Que"]) {
      const alt = await screen.findByRole("textbox", { name: "Alt text" });
      fireEvent.change(alt, { target: { value } });
    }

    expect(screen.getByRole("textbox", { name: "Alt text" })).toHaveProperty(
      "value",
      "Que",
    );
    expect(lastMarkdown(onChange)).toContain(
      "![Que](http://s3.test/blog/images/abc.png)",
    );
  });

  it("inserts every image of a multi-file upload, none replacing another", async () => {
    let n = 0;
    const { onChange } = await setup("Before", async () => ({
      ok: true,
      url: `http://s3.test/blog/images/${++n}.png`,
    }));

    await act(async () => {
      fireEvent.change(screen.getByLabelText("Upload image"), {
        target: { files: [png("one.png"), png("two.png")] },
      });
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Upload image"), {
        target: { files: [png("three.png")] },
      });
    });

    const md = lastMarkdown(onChange);
    expect(md).toContain("Before");
    for (const [alt, i] of [
      ["one", 1],
      ["two", 2],
      ["three", 3],
    ] as const) {
      expect(md).toContain(`![${alt}](http://s3.test/blog/images/${i}.png)`);
    }
  });

  it("shows no alt text field when no image is selected", async () => {
    await setup("text\n\n![query plan](http://s3.test/blog/images/abc.png)");

    expect(screen.queryByRole("textbox", { name: "Alt text" })).toBeNull();
  });

  it("uploads a pasted image", async () => {
    const upload = vi.fn(async () => ({
      ok: true as const,
      url: "http://s3.test/blog/images/abc.png",
    }));
    const { body } = await setup("", upload);

    const file = png();
    await act(async () => {
      fireEvent.paste(body, {
        clipboardData: {
          files: [file],
          items: [],
          types: ["Files"],
          getData: () => "",
        },
      });
    });

    expect(upload).toHaveBeenCalledExactlyOnceWith(file);
  });

  it("shows a failed upload without inserting anything", async () => {
    const upload = vi.fn(async () => ({
      ok: false as const,
      message: "The image store refused the file.",
    }));
    const { onChange } = await setup("", upload);

    await act(async () => {
      fireEvent.change(screen.getByLabelText("Upload image"), {
        target: { files: [png()] },
      });
    });

    expect((await screen.findByRole("alert")).textContent).toContain(
      "The image store refused the file.",
    );
    expect(onChange).not.toHaveBeenCalled();
  });
});
