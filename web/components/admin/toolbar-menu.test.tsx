import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ToolbarMenu, type MenuItem } from "@/components/admin/toolbar-menu";

function setup(items?: MenuItem[]) {
  const picked: string[] = [];
  const list: MenuItem[] = items ?? [
    { label: "Normal text", onSelect: () => picked.push("normal") },
    {
      label: "Heading 2",
      checked: true,
      onSelect: () => picked.push("h2"),
    },
    { label: "Heading 3", onSelect: () => picked.push("h3") },
  ];
  render(
    <>
      <ToolbarMenu label="Text style" kind="radio" items={list}>
        Heading 2
      </ToolbarMenu>
      <p>Outside</p>
    </>,
  );
  const trigger = screen.getByRole("button", { name: "Text style" });
  return { trigger, picked };
}

describe("ToolbarMenu", () => {
  it("starts closed, as a button that opens a menu", () => {
    const { trigger } = setup();

    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.textContent).toContain("Heading 2");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens on click with focus on the checked item", () => {
    const { trigger } = setup();

    fireEvent.click(trigger);

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("menu", { name: "Text style" });
    const items = screen.getAllByRole("menuitemradio");
    expect(items.map((item) => item.textContent)).toEqual([
      "Normal text",
      "Heading 2",
      "Heading 3",
    ]);
    expect(items[1].getAttribute("aria-checked")).toBe("true");
    expect(items[0].getAttribute("aria-checked")).toBe("false");
    expect(menu.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(items[1]);
  });

  it("opens from the keyboard on the first item when none is checked", () => {
    const { trigger } = setup([
      { label: "Code block", onSelect: () => {} },
      { label: "Table", onSelect: () => {} },
    ]);

    fireEvent.keyDown(trigger, { key: "ArrowDown" });

    expect(document.activeElement).toBe(
      screen.getByRole("menuitemradio", { name: "Code block" }),
    );
  });

  it("moves through items with the arrow keys, Home and End, wrapping", () => {
    const { trigger } = setup();
    fireEvent.click(trigger);
    const [normal, h2, h3] = screen.getAllByRole("menuitemradio");

    fireEvent.keyDown(h2, { key: "ArrowDown" });
    expect(document.activeElement).toBe(h3);
    fireEvent.keyDown(h3, { key: "ArrowDown" });
    expect(document.activeElement).toBe(normal);
    fireEvent.keyDown(normal, { key: "ArrowUp" });
    expect(document.activeElement).toBe(h3);
    fireEvent.keyDown(h3, { key: "Home" });
    expect(document.activeElement).toBe(normal);
    fireEvent.keyDown(normal, { key: "End" });
    expect(document.activeElement).toBe(h3);
  });

  it("runs the chosen item and closes", () => {
    const { trigger, picked } = setup();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Heading 3" }));

    expect(picked).toEqual(["h3"]);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes on Escape and gives focus back to its button", () => {
    const { trigger, picked } = setup();

    fireEvent.click(trigger);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(picked).toEqual([]);
  });

  it("closes on Tab from its button, so Tab moves on to the next control", () => {
    const { trigger } = setup();

    fireEvent.click(trigger);
    // The browser moves focus after keydown, from wherever focus is then.
    // Left on the removed item, it would restart from the top of the page.
    const notPrevented = fireEvent.keyDown(document.activeElement!, {
      key: "Tab",
    });

    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(notPrevented).toBe(true);
  });

  it("closes on a click outside it", () => {
    const { trigger } = setup();

    fireEvent.click(trigger);
    fireEvent.pointerDown(screen.getByText("Outside"));

    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("keeps a mouse press from taking focus from the editor", () => {
    const { trigger } = setup();

    // fireEvent returns false when the handler calls preventDefault.
    expect(fireEvent.mouseDown(trigger)).toBe(false);
    fireEvent.click(trigger);
    expect(
      fireEvent.mouseDown(
        screen.getByRole("menuitemradio", { name: "Heading 3" }),
      ),
    ).toBe(false);
  });

  it("uses plain menu items and shows each shortcut", () => {
    const onSelect = vi.fn();
    render(
      <ToolbarMenu
        label="Insert"
        items={[{ label: "Divider", shortcut: "---", onSelect }]}
      >
        Insert
      </ToolbarMenu>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Insert" }));
    const item = screen.getByRole("menuitem", { name: "Divider" });
    expect(item.textContent).toContain("---");
    fireEvent.keyDown(item, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledOnce();
  });
});
