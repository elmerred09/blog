"use client";

import type { Editor as TiptapEditor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import {
  Bold,
  Code,
  Ellipsis,
  Image as ImageIcon,
  Italic,
  Link,
  List,
  ListOrdered,
  Minus,
  Plus,
  Quote,
  Redo2,
  RemoveFormatting,
  SquareCode,
  Strikethrough,
  Table,
  Undo2,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { ToolbarMenu } from "@/components/admin/toolbar-menu";
import { editorExtensions } from "@/lib/admin/editor-extensions";
import { altFromFileName, type UploadResult } from "@/lib/admin/upload";

type Props = {
  // The current markdown. Read again if the editor is recreated: hiding the
  // route runs effect cleanup, and Tiptap then destroys the instance and
  // builds a new one from `content`. A string from the first render would
  // drop edits until a full reload.
  markdown: RefObject<string>;
  // Called with the whole document as markdown after every change.
  onChange: (markdown: string) => void;
  upload: (file: File) => Promise<UploadResult>;
};

// Toolbar icons share one size.
const ICON = "size-4";

// The text style menu shows each heading at a size like its own.
const HEADING_PREVIEW = {
  2: "text-lg font-semibold",
  3: "text-base font-semibold",
  4: "text-sm font-semibold",
} as const;

// The types internal/media accepts; the API checks them again before signing.
const IMAGE_TYPES = "image/png,image/jpeg,image/webp,image/gif";

function imageFiles(data: DataTransfer | null): File[] {
  return [...(data?.files ?? [])].filter((f) => f.type.startsWith("image/"));
}

export function Editor({ markdown, onChange, upload }: Props) {
  const [uploads, setUploads] = useState<string[]>([]);
  const [failures, setFailures] = useState<string[]>([]);
  // editorProps closures are created once, before the editor exists.
  const editorRef = useRef<TiptapEditor | null>(null);

  async function insertImages(files: File[], pos?: number) {
    for (const file of files) {
      setUploads((u) => [...u, file.name]);
      const result = await upload(file);
      setUploads((u) => u.filter((name) => name !== file.name));
      const editor = editorRef.current;
      if (!result.ok) {
        setFailures((f) => [...f, `${file.name}: ${result.message}`]);
        continue;
      }
      if (!editor || editor.isDestroyed) {
        return;
      }
      const image = {
        type: "image",
        attrs: { src: result.url, alt: altFromFileName(file.name) },
      };
      // A selected image (the one just uploaded, say) stays, and the new one
      // goes after it: insertContent would replace the selection.
      const { selection } = editor.state;
      const at =
        pos ?? (selection instanceof NodeSelection ? selection.to : undefined);
      const chain = editor.chain().focus();
      if (at === undefined) {
        chain.insertContent(image).run();
      } else {
        chain
          .insertContentAt(Math.min(at, editor.state.doc.content.size), image)
          .run();
      }
      selectImage(editor, result.url);
    }
  }

  const editor = useEditor({
    extensions: editorExtensions(),
    // A getter, so the spread in Tiptap's create path reads markdown.current
    // at recreation time, not the string from the last render.
    get content() {
      return markdown.current;
    },
    contentType: "markdown",
    // Rendered on the client only; see post-editor-loader.tsx.
    immediatelyRender: false,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Body",
        // The pre colors are the published page's: #f7f7f7 and the body text.
        // Typography's own pre is zinc-800 with light text, and prose-invert
        // would keep that.
        class: [
          "prose max-w-none prose-zinc min-h-96 px-4 py-3 focus:outline-none",
          "[--tw-prose-pre-bg:#f7f7f7] [--tw-prose-pre-code:rgba(0,0,0,0.8)]",
        ].join(" "),
      },
      handlePaste: (_view, event) => {
        const files = imageFiles(event.clipboardData);
        if (files.length === 0) {
          return false;
        }
        void insertImages(files);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        const files = moved ? [] : imageFiles(event.dataTransfer);
        if (files.length === 0) {
          return false;
        }
        event.preventDefault();
        const at = view.posAtCoords({
          left: event.clientX,
          top: event.clientY,
        });
        void insertImages(files, at?.pos);
        return true;
      },
    },
    onCreate: ({ editor }) => {
      editorRef.current = editor;
    },
    onUpdate: ({ editor }) => onChange(editor.getMarkdown()),
  });

  const toolbar = useRef<HTMLDivElement>(null);
  useToolbarClearance(editor, toolbar);

  if (!editor) {
    return (
      <EditorFrame toolbarRef={toolbar} toolbar={null}>
        {null}
      </EditorFrame>
    );
  }

  return (
    <EditorFrame
      toolbarRef={toolbar}
      toolbar={
        <Toolbar
          editor={editor}
          onImages={(files) => void insertImages(files)}
        />
      }
    >
      <EditorContent editor={editor} />
      {(uploads.length > 0 || failures.length > 0) && (
        <div className="space-y-1 border-t border-zinc-200 px-4 py-2 text-sm dark:border-zinc-800">
          {uploads.map((name) => (
            <p key={name} className="text-zinc-500">
              Uploading {name}…
            </p>
          ))}
          {failures.length > 0 && (
            <div role="alert" className="text-red-700 dark:text-red-400">
              {failures.map((message, i) => (
                <p key={i}>Upload failed. {message}</p>
              ))}
              <button
                type="button"
                onClick={() => setFailures([])}
                className="cursor-pointer underline"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}
    </EditorFrame>
  );
}

// Selects the image with this src, so the toolbar shows its alt text, which
// starts as the file name and is worth replacing. Each upload has a unique
// URL, so the src finds the image just inserted.
function selectImage(editor: TiptapEditor, src: string) {
  let at: number | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "image" && node.attrs.src === src) {
      at = pos;
    }
    return at === null;
  });
  if (at !== null) {
    editor.chain().focus().setNodeSelection(at).run();
  }
}

// Keeps lines scrolled into view below the sticky toolbar rather than under
// it, at the toolbar's current height (it wraps on narrow screens and grows
// with the alt text or language field). The browser moves the cursor itself
// for arrow keys and clicks, and keeps clear of the page's scroll-padding;
// ProseMirror scrolls for its own edits (typing, undo) by its scroll margin
// and threshold, and doesn't read scroll-padding.
function useToolbarClearance(
  editor: TiptapEditor | null,
  toolbar: RefObject<HTMLDivElement | null>,
) {
  useEffect(() => {
    const bar = toolbar.current;
    if (!editor || !bar || typeof ResizeObserver === "undefined") {
      return;
    }
    const root = document.documentElement;
    const before = root.style.scrollPaddingTop;
    const observer = new ResizeObserver(() => {
      const top = bar.offsetHeight + 8;
      root.style.scrollPaddingTop = `${top}px`;
      if (!editor.isDestroyed) {
        // ProseMirror's default is 5 on every side.
        const margin = { top, bottom: 5, left: 5, right: 5 };
        editor.view.setProps({ scrollMargin: margin, scrollThreshold: margin });
      }
    });
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.scrollPaddingTop = before;
    };
  }, [editor, toolbar]);
}

function EditorFrame({
  toolbarRef,
  toolbar,
  children,
}: {
  toolbarRef: RefObject<HTMLDivElement | null>;
  toolbar: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="rounded border border-zinc-300 dark:border-zinc-700">
      {/* Sticky, so a long post's toolbar stays in view while scrolling. */}
      <div
        ref={toolbarRef}
        className="sticky top-0 z-10 flex min-h-10 flex-wrap items-center gap-1 rounded-t border-b border-zinc-200 bg-background px-2 py-1 dark:border-zinc-800"
      >
        {toolbar}
      </div>
      {children}
    </div>
  );
}

function Toolbar({
  editor,
  onImages,
}: {
  editor: TiptapEditor;
  onImages: (files: File[]) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      h4: e.isActive("heading", { level: 4 }),
      bulletList: e.isActive("bulletList"),
      orderedList: e.isActive("orderedList"),
      blockquote: e.isActive("blockquote"),
      link: e.isActive("link"),
      codeBlock: e.isActive("codeBlock"),
      language: String(e.getAttributes("codeBlock").language ?? ""),
      table: e.isActive("table"),
      image: e.isActive("image"),
      alt: String(e.getAttributes("image").alt ?? ""),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });

  const chain = () => editor.chain().focus();

  function editLink() {
    const current = String(editor.getAttributes("link").href ?? "");
    const href = window.prompt("Link URL (empty to remove)", current);
    if (href === null) {
      return;
    }
    if (href.trim() === "") {
      chain().extendMarkRange("link").unsetLink().run();
    } else {
      chain().extendMarkRange("link").setLink({ href: href.trim() }).run();
    }
  }

  const textStyle = state.h2
    ? "Heading 2"
    : state.h3
      ? "Heading 3"
      : state.h4
        ? "Heading 4"
        : "Normal text";

  return (
    <>
      <ToolbarMenu
        label="Text style"
        kind="radio"
        items={[
          {
            label: "Normal text",
            shortcut: "Ctrl+Alt+0",
            checked: textStyle === "Normal text",
            onSelect: () => chain().setParagraph().run(),
          },
          ...([2, 3, 4] as const).map((level) => ({
            label: `Heading ${level}`,
            shortcut: `Ctrl+Alt+${level}`,
            checked: textStyle === `Heading ${level}`,
            labelClassName: HEADING_PREVIEW[level],
            onSelect: () => chain().setHeading({ level }).run(),
          })),
        ]}
      >
        <span className="w-24 text-left">{textStyle}</span>
      </ToolbarMenu>
      <Separator />
      <Button
        label="Bold"
        shortcut="Ctrl+B"
        pressed={state.bold}
        onClick={() => chain().toggleBold().run()}
      >
        <Bold aria-hidden className={ICON} />
      </Button>
      <Button
        label="Italic"
        shortcut="Ctrl+I"
        pressed={state.italic}
        onClick={() => chain().toggleItalic().run()}
      >
        <Italic aria-hidden className={ICON} />
      </Button>
      <Button
        label="Inline code"
        shortcut="Ctrl+E"
        pressed={state.code}
        onClick={() => chain().toggleCode().run()}
      >
        <Code aria-hidden className={ICON} />
      </Button>
      <ToolbarMenu
        label="More formatting"
        chevron={false}
        items={[
          {
            label: "Strikethrough",
            icon: <Strikethrough className="size-4" />,
            shortcut: "Ctrl+Shift+S",
            checked: state.strike,
            onSelect: () => chain().toggleStrike().run(),
          },
          {
            label: "Clear formatting",
            icon: <RemoveFormatting className="size-4" />,
            onSelect: () => chain().unsetAllMarks().run(),
          },
        ]}
      >
        <Ellipsis aria-hidden className={ICON} />
      </ToolbarMenu>
      <Separator />
      <Button
        label="Bullet list"
        shortcut="Ctrl+Shift+8"
        pressed={state.bulletList}
        onClick={() => chain().toggleBulletList().run()}
      >
        <List aria-hidden className={ICON} />
      </Button>
      <Button
        label="Numbered list"
        shortcut="Ctrl+Shift+7"
        pressed={state.orderedList}
        onClick={() => chain().toggleOrderedList().run()}
      >
        <ListOrdered aria-hidden className={ICON} />
      </Button>
      <Separator />
      <Button label="Link" pressed={state.link} onClick={editLink}>
        <Link aria-hidden className={ICON} />
      </Button>
      <Button label="Image" onClick={() => fileInput.current?.click()}>
        <ImageIcon aria-hidden className={ICON} />
      </Button>
      <ToolbarMenu
        label="Insert"
        items={[
          {
            label: "Code block",
            icon: <SquareCode className="size-4" />,
            shortcut: "Ctrl+Alt+C",
            checked: state.codeBlock,
            onSelect: () => chain().toggleCodeBlock().run(),
          },
          {
            label: "Table",
            icon: <Table className="size-4" />,
            onSelect: () =>
              chain()
                .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                .run(),
          },
          {
            label: "Quote",
            icon: <Quote className="size-4" />,
            shortcut: "Ctrl+Shift+B",
            checked: state.blockquote,
            onSelect: () => chain().toggleBlockquote().run(),
          },
          {
            label: "Divider",
            icon: <Minus className="size-4" />,
            shortcut: "---",
            onSelect: () => chain().setHorizontalRule().run(),
          },
        ]}
      >
        <Plus aria-hidden className={ICON} />
        Insert
      </ToolbarMenu>
      {state.codeBlock && (
        <input
          aria-label="Code language"
          placeholder="language"
          value={state.language}
          onChange={(event) =>
            editor
              .chain()
              .updateAttributes("codeBlock", {
                language: event.target.value.trim() || null,
              })
              .run()
          }
          className="w-24 rounded border border-zinc-300 px-1.5 py-0.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
        />
      )}
      {state.table && (
        <>
          <Button label="Add row" onClick={() => chain().addRowAfter().run()}>
            +Row
          </Button>
          <Button
            label="Add column"
            onClick={() => chain().addColumnAfter().run()}
          >
            +Col
          </Button>
          <Button label="Delete row" onClick={() => chain().deleteRow().run()}>
            −Row
          </Button>
          <Button
            label="Delete column"
            onClick={() => chain().deleteColumn().run()}
          >
            −Col
          </Button>
          <Button
            label="Delete table"
            onClick={() => chain().deleteTable().run()}
          >
            ×Table
          </Button>
        </>
      )}
      {state.image && (
        <input
          aria-label="Alt text"
          placeholder="Describe the image for screen readers"
          value={state.alt}
          onChange={(event) =>
            editor
              .chain()
              .updateAttributes("image", { alt: event.target.value })
              .run()
          }
          className="w-80 max-w-full rounded border border-zinc-300 px-1.5 py-0.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
        />
      )}
      <input
        ref={fileInput}
        type="file"
        accept={IMAGE_TYPES}
        multiple
        hidden
        aria-label="Upload image"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length > 0) {
            onImages(files);
          }
        }}
      />
      {/* Undo and redo sit at the far end. */}
      <div className="ml-auto flex items-center">
        <Button
          label="Undo"
          shortcut="Ctrl+Z"
          disabled={!state.canUndo}
          onClick={() => chain().undo().run()}
        >
          <Undo2 aria-hidden className={ICON} />
        </Button>
        <Button
          label="Redo"
          shortcut="Ctrl+Shift+Z"
          disabled={!state.canRedo}
          onClick={() => chain().redo().run()}
        >
          <Redo2 aria-hidden className={ICON} />
        </Button>
      </div>
    </>
  );
}

function Button({
  label,
  shortcut,
  pressed,
  disabled,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={shortcut ? `${label} (${shortcut})` : label}
      disabled={disabled}
      // A mousedown would move focus to the button. Tiptap then waits a frame
      // to focus the editor again, and a keystroke in that frame is lost.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="inline-flex h-8 min-w-8 cursor-pointer items-center justify-center rounded px-1.5 text-sm text-zinc-700 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 aria-pressed:bg-zinc-200 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:aria-pressed:bg-zinc-700"
    >
      {children}
    </button>
  );
}

function Separator() {
  return (
    <span aria-hidden className="mx-1 h-5 w-px bg-zinc-200 dark:bg-zinc-700" />
  );
}
