"use client";

import { Check, ChevronDown } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

export type MenuItem = {
  label: string;
  onSelect: () => void;
  icon?: ReactNode;
  // Shown on the right, like a menu's keyboard shortcut.
  shortcut?: string;
  // A check mark and aria-checked: on for radio menus, and for an item that
  // toggles something (strikethrough, a quote).
  checked?: boolean;
  // Classes for the label, to preview a style (a heading's size).
  labelClassName?: string;
};

type Props = {
  label: string;
  items: MenuItem[];
  // "radio" for a menu that shows one current choice, like the text style.
  kind?: "radio" | "plain";
  // The button's content. Its accessible name is always the label.
  children: ReactNode;
  // A down arrow after the content; off for an icon-only "more" button.
  chevron?: boolean;
};

// A toolbar button that opens a menu: the ARIA menu button pattern. Arrow
// keys, Home and End move through the items, Enter or Space runs one,
// Escape closes it and returns focus to the button, and a click outside or
// Tab closes it. Mouse presses don't take focus, like the toolbar's buttons,
// so the editor keeps its selection.
export function ToolbarMenu({
  label,
  items,
  kind = "plain",
  children,
  chevron = true,
}: Props) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();

  // On opening, focus the current choice, else the first item.
  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const checked = items.findIndex((item) => item.checked);
    itemRefs.current[Math.max(checked, 0)]?.focus();
    // Only on opening: items change on every editor update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function focusItem(index: number) {
    const count = items.length;
    itemRefs.current[(index + count) % count]?.focus();
  }

  function select(item: MenuItem) {
    setOpen(false);
    item.onSelect();
  }

  function onTriggerKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  }

  function onItemKeyDown(event: KeyboardEvent, index: number) {
    const moves: Record<string, number> = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      Home: 0,
      End: items.length - 1,
    };
    if (event.key in moves) {
      event.preventDefault();
      focusItem(moves[event.key]);
    } else if (event.key === "Enter" || event.key === " ") {
      // Handled here, not by the button's own click, so it runs once.
      event.preventDefault();
      select(items[index]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    } else if (event.key === "Tab") {
      // Tab's default action runs after this handler, from wherever focus
      // is then. Closing removes the focused item, which would leave focus
      // on <body>; from the button, Tab and Shift+Tab move to its neighbors.
      trigger.current?.focus();
      setOpen(false);
    }
  }

  const role = (item: MenuItem) =>
    kind === "radio"
      ? "menuitemradio"
      : item.checked === undefined
        ? "menuitem"
        : "menuitemcheckbox";

  return (
    <div ref={wrapper} className="relative inline-flex">
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={label}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((was) => !was)}
        onKeyDown={onTriggerKeyDown}
        className="inline-flex h-8 cursor-pointer items-center gap-1 rounded px-1.5 text-sm text-zinc-700 hover:bg-zinc-100 aria-expanded:bg-zinc-200 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:aria-expanded:bg-zinc-700"
      >
        {children}
        {chevron && (
          <ChevronDown aria-hidden className="size-3.5 text-zinc-500" />
        )}
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          className="absolute top-full left-0 z-20 mt-1 w-max min-w-52 rounded-md border border-zinc-200 bg-background p-1 shadow-lg dark:border-zinc-700"
        >
          {items.map((item, index) => (
            <button
              key={item.label}
              ref={(el) => {
                itemRefs.current[index] = el;
              }}
              type="button"
              role={role(item)}
              aria-label={item.label}
              aria-checked={
                role(item) === "menuitem" ? undefined : Boolean(item.checked)
              }
              tabIndex={-1}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(item)}
              onKeyDown={(event) => onItemKeyDown(event, index)}
              className="flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-sm whitespace-nowrap text-zinc-800 outline-none hover:bg-zinc-100 focus-visible:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800"
            >
              {/* Radio menus mark the current choice on the left; other
                  menus keep that spot for icons and put a check on the
                  right. */}
              <span aria-hidden className="flex size-4 shrink-0 justify-center">
                {kind === "radio"
                  ? item.checked && <Check className="size-4" />
                  : item.icon}
              </span>
              <span className={`flex-1 ${item.labelClassName ?? ""}`}>
                {item.label}
              </span>
              {item.shortcut && (
                <span aria-hidden className="font-mono text-xs text-zinc-500">
                  {item.shortcut}
                </span>
              )}
              {kind !== "radio" && item.checked && (
                <Check aria-hidden className="size-4 text-zinc-600" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
