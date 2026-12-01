import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { RenderedHtml } from "@/components/rendered-html";

const diagram =
  '<p><img src="https://media.example/a.png" alt="Round trips"></p>';
const linked =
  '<p><a href="https://example.com"><img src="https://media.example/b.png" alt="Linked"></a></p>';

function renderBody(html: string) {
  return render(<RenderedHtml html={html} className="prose" />);
}

describe("RenderedHtml image zoom", () => {
  it("makes each image outside a link a button that enlarges it", () => {
    renderBody(diagram + linked);

    const zoomable = screen.getAllByRole("button", { name: /^Enlarge image/ });
    expect(zoomable).toHaveLength(1);
    expect(zoomable[0]).toHaveProperty("tagName", "IMG");
    expect(zoomable[0].getAttribute("aria-label")).toBe(
      "Enlarge image: Round trips",
    );
    expect(screen.getByAltText("Linked").hasAttribute("role")).toBe(false);
  });

  it("opens the image large on click, with the same source and alt text", () => {
    renderBody(diagram);

    fireEvent.click(screen.getByRole("button", { name: /^Enlarge image/ }));

    const dialog = screen.getByRole("dialog", { name: "Enlarged image" });
    expect(dialog.hasAttribute("open")).toBe(true);
    const large = within(dialog).getByRole("img", { name: "Round trips" });
    expect(large.getAttribute("src")).toBe("https://media.example/a.png");
  });

  it("opens with Enter and Space from the keyboard", () => {
    renderBody(diagram);
    const image = screen.getByRole("button", { name: /^Enlarge image/ });

    fireEvent.keyDown(image, { key: "Enter" });
    expect(screen.getByRole("dialog")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // Space opens on release, like a native button. Opening on keydown moves
    // focus to Close, and the keyup then clicks it.
    fireEvent.keyDown(image, { key: " " });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyUp(image, { key: " " });
    expect(screen.getByRole("dialog")).not.toBeNull();
  });

  it("doesn't scroll the page when Space is pressed on an image", () => {
    renderBody(diagram);
    const image = screen.getByRole("button", { name: /^Enlarge image/ });

    expect(fireEvent.keyDown(image, { key: " " })).toBe(false);
  });

  it("closes from the close button and returns focus to the image", () => {
    renderBody(diagram);
    const image = screen.getByRole("button", { name: /^Enlarge image/ });

    fireEvent.click(image);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(image);
  });

  it("closes on a click outside the image, but not on the image", () => {
    renderBody(diagram);
    fireEvent.click(screen.getByRole("button", { name: /^Enlarge image/ }));
    const dialog = screen.getByRole("dialog");

    fireEvent.click(within(dialog).getByRole("img"));
    expect(screen.queryByRole("dialog")).not.toBeNull();

    fireEvent.click(dialog);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes on Escape", () => {
    renderBody(diagram);
    fireEvent.click(screen.getByRole("button", { name: /^Enlarge image/ }));

    // The browser fires cancel on Escape; jsdom doesn't, so fire it here.
    fireEvent(screen.getByRole("dialog"), new Event("cancel"));

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("labels an image without alt text generically", () => {
    renderBody('<p><img src="https://media.example/c.png" alt=""></p>');

    expect(
      screen.getByRole("button", { name: "Enlarge image" }),
    ).not.toBeNull();
  });
});
