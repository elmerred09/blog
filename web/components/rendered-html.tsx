"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Props = {
  html: string;
  className: string;
};

type CodeBlock = { host: HTMLElement; pre: HTMLPreElement };

type Zoomed = { src: string; alt: string; trigger: HTMLImageElement };

// Rendered post HTML, with a copy button on each code block, and each image
// opening large on click. Both are added after mount, into the HTML React
// doesn't manage, so the server HTML and hydration stay the plain rendered
// post.
export function RenderedHtml({ html, className }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [blocks, setBlocks] = useState<CodeBlock[]>([]);
  const [zoomed, setZoomed] = useState<Zoomed | null>(null);

  useEffect(() => {
    const root = ref.current;
    if (root === null) {
      return;
    }
    setBlocks(Array.from(root.querySelectorAll("pre"), withButtonHost));

    // An image inside a link stays a link.
    for (const img of root.querySelectorAll("img")) {
      if (img.closest("a") === null) {
        makeZoomable(img);
      }
    }
    const open = (img: HTMLImageElement) =>
      setZoomed({
        src: img.getAttribute("src") ?? "",
        alt: img.alt,
        trigger: img,
      });
    const onClick = (event: MouseEvent) => {
      const img = zoomTarget(event.target);
      if (img !== null) {
        open(img);
      }
    };
    // Like a native button: Enter opens on keydown, Space on keyup. Opening
    // on Space's keydown would move focus to Close, and the keyup would then
    // click it and shut the dialog straight away.
    const onKeyDown = (event: KeyboardEvent) => {
      const img = zoomTarget(event.target);
      if (img === null) {
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        open(img);
      } else if (event.key === " ") {
        // Keeps the page from scrolling.
        event.preventDefault();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const img = zoomTarget(event.target);
      if (img !== null && event.key === " ") {
        event.preventDefault();
        open(img);
      }
    };
    root.addEventListener("click", onClick);
    root.addEventListener("keydown", onKeyDown);
    root.addEventListener("keyup", onKeyUp);
    return () => {
      root.removeEventListener("click", onClick);
      root.removeEventListener("keydown", onKeyDown);
      root.removeEventListener("keyup", onKeyUp);
    };
  }, [html]);

  return (
    <>
      {/* html comes from our markdown renderer, which escapes raw HTML. */}
      <div
        ref={ref}
        className={className}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {blocks.map(({ host, pre }, i) =>
        createPortal(<CopyButton pre={pre} />, host, i),
      )}
      {zoomed !== null && (
        <ImageZoom image={zoomed} onClose={() => setZoomed(null)} />
      )}
    </>
  );
}

// Makes an image a button that opens it large. An img with a role, rather
// than a wrapping button, so the image's layout in the prose doesn't change.
// Idempotent, like withButtonHost.
function makeZoomable(img: HTMLImageElement) {
  img.dataset.zoomable = "";
  img.setAttribute("role", "button");
  img.tabIndex = 0;
  img.setAttribute("aria-haspopup", "dialog");
  img.setAttribute(
    "aria-label",
    img.alt === "" ? "Enlarge image" : `Enlarge image: ${img.alt}`,
  );
  img.classList.add(
    "cursor-zoom-in",
    "focus-visible:outline-2",
    "focus-visible:outline-offset-4",
    "focus-visible:outline-brand",
  );
}

function zoomTarget(target: EventTarget | null): HTMLImageElement | null {
  return target instanceof HTMLImageElement && "zoomable" in target.dataset
    ? target
    : null;
}

// The enlarged image, in a modal dialog over a dark backdrop. It's shown at
// its natural size up to the window's, so a small image isn't blown up into
// a blur. Mounted only while open: Escape, the close button and a click
// outside the image unmount it, and focus goes back to the inline image.
function ImageZoom({ image, onClose }: { image: Zoomed; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog === null) {
      return;
    }
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    dialog.showModal();
    const trigger = image.trigger;
    return () => {
      if (dialog.open) {
        dialog.close();
      }
      root.style.overflow = overflow;
      trigger.focus();
    };
  }, [image.trigger]);

  return (
    <dialog
      ref={ref}
      aria-label="Enlarged image"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 m-0 flex h-dvh max-h-none w-screen max-w-none cursor-zoom-out items-center justify-center bg-transparent p-4 backdrop:bg-black/80 sm:p-10"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- the post's own image URL, already loaded inline; next/image would fetch it again through the optimizer. */}
      <img
        src={image.src}
        alt={image.alt}
        className="h-auto max-h-full w-auto max-w-full cursor-default rounded-lg"
      />
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute top-3 right-3 flex size-10 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
          <path
            d="M6 6l12 12M18 6L6 18"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </dialog>
  );
}

// Wraps the pre in a positioned div with a host for the button beside it.
// Outside the pre, the button stays put when the code scrolls sideways. The
// wrapper takes over the pre's margins as they were computed in place, so
// prose rules that depend on position (no top margin after a heading) still
// hold and nothing moves. Idempotent: an effect can run twice in dev.
function withButtonHost(pre: HTMLPreElement): CodeBlock {
  let wrapper = pre.parentElement;
  if (wrapper === null || !("codeBlock" in wrapper.dataset)) {
    const { marginTop, marginBottom } = getComputedStyle(pre);
    wrapper = document.createElement("div");
    wrapper.dataset.codeBlock = "";
    wrapper.className = "group/code relative";
    wrapper.style.marginTop = marginTop;
    wrapper.style.marginBottom = marginBottom;
    pre.style.marginTop = "0";
    pre.style.marginBottom = "0";
    pre.before(wrapper);
    wrapper.append(pre);
  }
  let host = wrapper.querySelector<HTMLElement>(":scope > [data-copy-host]");
  if (host === null) {
    host = document.createElement("div");
    host.dataset.copyHost = "";
    host.className = "absolute top-2 right-2";
    wrapper.append(host);
  }
  return { host, pre };
}

type CopyState = "idle" | "copied" | "failed";

const labels: Record<CopyState, string> = {
  idle: "Copy",
  copied: "Copied",
  failed: "Copy failed",
};

function CopyButton({ pre }: { pre: HTMLPreElement }) {
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state === "idle") {
      return;
    }
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    // Each line ends in a newline, including the last.
    const text = (pre.textContent ?? "").replace(/\n$/, "");
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <button
      type="button"
      aria-label={state === "idle" ? "Copy code" : labels[state]}
      onClick={copy}
      className={[
        "cursor-pointer rounded-md border border-line bg-background px-2 py-1 font-sans text-xs font-medium text-muted",
        "hover:border-line-strong hover:text-foreground",
        // Idle, it shows on hover or focus where there's a pointer to hover
        // with, and always on touch screens. After a click it stays to report.
        state === "idle"
          ? "group-hover/code:opacity-100 focus-visible:opacity-100 [@media(hover:hover)]:opacity-0"
          : "",
      ].join(" ")}
    >
      {labels[state]}
    </button>
  );
}
