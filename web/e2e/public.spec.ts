import { expect, test, type Page } from "@playwright/test";

import {
  CODE_POST,
  DRAFT_POST,
  FIXTURE_IMAGE_ALT,
  FIXTURE_TAG,
  PAGING_POSTS,
  PUBLISHED_FIXTURES,
  SCHEDULED_POST,
  SEARCH_POST,
} from "./fixtures";

// The admin specs publish posts while these run, and those are newer than
// every fixture. So these assert on fixture posts and their relative order,
// never on counts or positions. Not-found is streamed with a 200, so it's
// asserted by its heading, not a status code.

// The most pages the list walk follows before giving up on the last one.
const MAX_PAGES = 10;

async function listedTitles(page: Page): Promise<string[]> {
  await expect(page.getByRole("article").first()).toBeVisible();
  return page
    .getByRole("article")
    .getByRole("heading", { level: 2 })
    .allTextContents();
}

test("the posts list pages through every published fixture, newest first", async ({
  page,
}) => {
  await page.goto("/");
  const titles = await listedTitles(page);
  let pages = 1;
  const older = page.getByRole("link", { name: "Older posts" });
  while ((await older.count()) > 0) {
    expect(pages, "too many pages; is the cursor advancing?").toBeLessThan(
      MAX_PAGES,
    );
    await page.goto((await older.getAttribute("href"))!);
    titles.push(...(await listedTitles(page)));
    pages++;
  }

  expect(pages).toBeGreaterThan(1);
  const fixtureTitles = PUBLISHED_FIXTURES.map((post) => post.title);
  expect(titles.filter((title) => fixtureTitles.includes(title))).toEqual(
    fixtureTitles,
  );
  expect(titles).not.toContain(DRAFT_POST.title);
  expect(titles).not.toContain(SCHEDULED_POST.title);
});

const FIXTURE_TITLES = new Set(PUBLISHED_FIXTURES.map((post) => post.title));

// fixtureTitlesOn is the fixture posts on the current page, in list order.
// Posts the admin specs publish are newer than every fixture, so they only
// ever land on the first page and are left out of the comparison.
async function fixtureTitlesOn(page: Page): Promise<string[]> {
  return (await listedTitles(page)).filter((title) =>
    FIXTURE_TITLES.has(title),
  );
}

test("Newer posts walks back to the first page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Newer posts" })).toHaveCount(0);

  const forward: string[][] = [];
  for (let n = 1; ; n++) {
    forward.push(await fixtureTitlesOn(page));
    const older = page.getByRole("link", { name: "Older posts" });
    if ((await older.count()) === 0) {
      break;
    }
    expect(n, "too many pages; is the cursor advancing?").toBeLessThan(
      MAX_PAGES,
    );
    await page.goto((await older.getAttribute("href"))!);
  }
  expect(forward.length).toBeGreaterThan(1);
  await expect(page.getByRole("link", { name: "Newer posts" })).toBeVisible();

  const back: string[][] = [];
  for (let n = 1; ; n++) {
    const newer = page.getByRole("link", { name: "Newer posts" });
    if ((await newer.count()) === 0) {
      break;
    }
    expect(n, "too many pages; is the cursor advancing?").toBeLessThan(
      MAX_PAGES,
    );
    await page.goto((await newer.getAttribute("href"))!);
    back.push(await fixtureTitlesOn(page));
  }

  // Every page but the first and the last is a fixed keyset slice. The first
  // page can gain posts published while this ran, which only pushes fixtures
  // down, so the returned first page's fixtures are a prefix of the original.
  const stable = forward.slice(1, -1).toReversed();
  expect(back.slice(0, stable.length)).toEqual(stable);
  const returned = back[back.length - 1];
  expect(forward[0].slice(0, returned.length)).toEqual(returned);
});

test("a post page shows its metadata and highlighted code", async ({
  page,
}) => {
  await page.goto(`/posts/${CODE_POST.slug}`);

  await expect(
    page.getByRole("heading", { level: 1, name: CODE_POST.title }),
  ).toBeVisible();
  await expect(page).toHaveTitle(`${CODE_POST.title} | Bits by Elmer`);
  await expect(page.locator("article time")).toHaveText("Jan 14, 2020");
  await expect(
    page.locator("article header").getByText("1 min read"),
  ).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Tags" }).getByRole("listitem"),
  ).toHaveText([FIXTURE_TAG, "Go"]);

  const code = page.locator("pre.chroma");
  await expect(code).toContainText('fmt.Println("hello, e2e")');
  // The HTML only carries chroma's class names; app/chroma.css colors them.
  const keyword = code.locator("span.kd", { hasText: "func" });
  await expect(keyword).toBeVisible();
  const color = (el: Element) => getComputedStyle(el).color;
  expect(await keyword.evaluate(color)).not.toBe(await code.evaluate(color));
});

test("an image in a post opens large on click and closes with Escape", async ({
  page,
}) => {
  await page.goto(`/posts/${CODE_POST.slug}`);
  const inline = page.getByRole("button", {
    name: `Enlarge image: ${FIXTURE_IMAGE_ALT}`,
  });
  const inlineWidth = (await inline.boundingBox())!.width;

  await inline.click();
  const dialog = page.getByRole("dialog", { name: "Enlarged image" });
  await expect(dialog).toBeVisible();
  const large = dialog.getByRole("img", { name: FIXTURE_IMAGE_ALT });
  await expect(large).toBeVisible();
  expect((await large.boundingBox())!.width).toBeGreaterThan(inlineWidth);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(inline).toBeFocused();
});

for (const key of ["Enter", "Space"]) {
  test(`${key} on a focused image opens it large`, async ({ page }) => {
    await page.goto(`/posts/${CODE_POST.slug}`);
    const inline = page.getByRole("button", {
      name: `Enlarge image: ${FIXTURE_IMAGE_ALT}`,
    });

    await inline.focus();
    await page.keyboard.press(key);

    const dialog = page.getByRole("dialog", { name: "Enlarged image" });
    await expect(dialog).toBeVisible();
    await expect(page.getByRole("button", { name: "Close" })).toBeFocused();
  });
}

test("inline code has a background and no backticks", async ({ page }) => {
  await page.goto(`/posts/${CODE_POST.slug}`);

  const inline = page.locator("article p code", { hasText: "main.go" });
  await expect(inline).toHaveText("main.go");
  const style = await inline.evaluate((el) => ({
    before: getComputedStyle(el, "::before").content,
    after: getComputedStyle(el, "::after").content,
    background: getComputedStyle(el).backgroundColor,
  }));
  expect(style.before).toBe("none");
  expect(style.after).toBe("none");
  expect(style.background).not.toBe("rgba(0, 0, 0, 0)");

  // A code block keeps its own look: no inline box around its code.
  const block = await page
    .locator("pre.chroma code")
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(block).toBe("rgba(0, 0, 0, 0)");
});

test("a heading links to itself", async ({ page }) => {
  await page.goto(`/posts/${CODE_POST.slug}`);

  const heading = page.getByRole("heading", { level: 2, name: "Running it" });
  await heading.getByRole("link", { name: "Running it" }).click();

  await expect(page).toHaveURL(
    new RegExp(`/posts/${CODE_POST.slug}#running-it$`),
  );
  await expect(heading).toHaveAttribute("id", "running-it");
});

test("a code block's copy button copies its code", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/posts/${CODE_POST.slug}`);

  const block = page.locator("pre.chroma");
  await block.hover();
  // The button is added after hydration.
  await page.getByRole("button", { name: "Copy code" }).click();

  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(CODE_POST.body_md.split("```go\n")[1].split("\n```")[0]);
});

test("a post links to the posts on either side of it", async ({ page }) => {
  // Admin specs only publish posts newer than every fixture, so the search
  // post's neighbors are fixed: the code post above it, a paging post below.
  await page.goto(`/posts/${SEARCH_POST.slug}`);
  const nav = page.getByRole("navigation", { name: "More posts" });

  const older = PAGING_POSTS[PAGING_POSTS.length - 1];
  await expect(
    nav.getByRole("link", { name: `Older bit: ${older.title}` }),
  ).toHaveAttribute("href", `/posts/${older.slug}`);

  await nav
    .getByRole("link", { name: `Newer bit: ${CODE_POST.title}` })
    .click();
  await expect(page).toHaveURL(new RegExp(`/posts/${CODE_POST.slug}$`));
  await expect(
    page.getByRole("heading", { level: 1, name: CODE_POST.title }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "More posts" })
      .getByRole("link", { name: `Older bit: ${SEARCH_POST.title}` }),
  ).toBeVisible();
});

test("the oldest post has no older link", async ({ page }) => {
  await page.goto(`/posts/${PAGING_POSTS[0].slug}`);
  const nav = page.getByRole("navigation", { name: "More posts" });

  await expect(
    nav.getByRole("link", { name: `Newer bit: ${PAGING_POSTS[1].title}` }),
  ).toBeVisible();
  await expect(nav.getByRole("link", { name: /^Older bit/ })).toHaveCount(0);
});

test("a post page ends with the footer's copyright and links", async ({
  page,
}) => {
  await page.goto(`/posts/${CODE_POST.slug}`);

  const footer = page.getByRole("contentinfo");
  await expect(footer).toContainText(
    `© ${new Date().getFullYear()} Bits by Elmer`,
  );
  await expect(footer.getByRole("link", { name: "GitHub" })).toBeVisible();
  await expect(footer.getByRole("link", { name: "LinkedIn" })).toBeVisible();
});

test("a title in the posts list opens the post", async ({ page }) => {
  await page.goto("/");
  // Whichever post is newest: an admin spec may have published one.
  const [title] = await listedTitles(page);
  await page
    .getByRole("article")
    .getByRole("link", { name: title, exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/posts\/[^/]+$/);
  await expect(
    page.getByRole("heading", { level: 1, name: title, exact: true }),
  ).toBeVisible();
});

const notFoundCases = [
  { name: "an unknown slug", path: "/posts/e2e-no-such-post" },
  { name: "a draft", path: `/posts/${DRAFT_POST.slug}` },
  { name: "a scheduled post", path: `/posts/${SCHEDULED_POST.slug}` },
  { name: "a malformed cursor", path: "/?cursor=not-a-cursor" },
];

for (const { name, path } of notFoundCases) {
  test(`${name} shows not found`, async ({ page }) => {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { level: 1, name: "Not found" }),
    ).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(0);
  });
}

test("a topic opens its tag page, which pages through the tag's posts", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("region", { name: "Dive in by topic" })
    .getByRole("link", { name: FIXTURE_TAG })
    .click();

  await expect(page).toHaveURL(/\/tags\/e2e-fixtures$/);
  await expect(
    page.getByRole("heading", { level: 1, name: FIXTURE_TAG }),
  ).toBeVisible();
  await expect(page).toHaveTitle(`${FIXTURE_TAG} | Bits by Elmer`);
  const topics = page.getByRole("navigation", { name: "Topics" });
  await expect(
    topics.getByRole("link", { name: FIXTURE_TAG, exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    topics.getByRole("link", { name: "Go", exact: true }),
  ).toHaveAttribute("href", "/tags/go");

  const titles = await listedTitles(page);
  let pages = 1;
  const older = page.getByRole("link", { name: "Older posts" });
  while ((await older.count()) > 0) {
    expect(pages, "too many pages; is the cursor advancing?").toBeLessThan(
      MAX_PAGES,
    );
    await older.click();
    await expect(page).toHaveURL(/\/tags\/e2e-fixtures\?cursor=/);
    titles.push(...(await listedTitles(page)));
    pages++;
  }

  expect(pages).toBeGreaterThan(1);
  const fixtureTitles = PUBLISHED_FIXTURES.map((post) => post.title);
  expect(titles.filter((title) => fixtureTitles.includes(title))).toEqual(
    fixtureTitles,
  );
  expect(titles).not.toContain(DRAFT_POST.title);
  expect(titles).not.toContain(SCHEDULED_POST.title);
});

test("a post's tag opens that tag's page", async ({ page }) => {
  await page.goto(`/posts/${CODE_POST.slug}`);
  await page
    .getByRole("list", { name: "Tags" })
    .getByRole("link", { name: "Go" })
    .click();

  await expect(page).toHaveURL(/\/tags\/go$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Go" }),
  ).toBeVisible();
  expect(await listedTitles(page)).toContain(CODE_POST.title);
  expect(await listedTitles(page)).not.toContain(SEARCH_POST.title);
});

test("an unknown tag is not found", async ({ page }) => {
  await page.goto("/tags/no-such-tag");

  await expect(
    page.getByRole("heading", { level: 1, name: "Not found" }),
  ).toBeVisible();
});
