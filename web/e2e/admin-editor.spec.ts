import {
  env,
  expect,
  expectNotFound,
  field,
  fillPost,
  openEditor,
  save,
  test,
  uniqueSlug,
} from "./admin";
import { CODE_POST, createPost } from "./fixtures";

// Every spec writes its own posts under a unique slug and reads only those,
// so they can run in parallel with each other and with the public specs.

test("back confirms before discarding unsaved edits", async ({
  page,
}, testInfo) => {
  const slug = uniqueSlug(testInfo, "unsaved");
  const title = `Unsaved ${slug}`;
  await openEditor(page, "/admin/posts/new");

  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await openEditor(page, "/admin/posts/new");
  await field(page, "Title").fill(title);
  await page.getByRole("link", { name: "Back" }).click();
  const dialog = page.getByRole("dialog", { name: "Discard unsaved changes?" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/posts\/new$/);

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(field(page, "Title")).toHaveValue(title);

  await page.getByRole("link", { name: "Back" }).click();
  await page.mouse.click(8, 8);
  await expect(dialog).toHaveCount(0);
  await expect(field(page, "Title")).toHaveValue(title);

  await page.getByRole("link", { name: "Back" }).click();
  await dialog.getByRole("button", { name: "Keep editing" }).click();
  await expect(field(page, "Title")).toHaveValue(title);

  await page.getByRole("link", { name: "Back" }).click();
  await dialog.getByRole("link", { name: "Discard changes" }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/posts\/new$/);
  await expect(dialog).toHaveCount(0);
  await expect(field(page, "Title")).toHaveValue(title);

  await fillPost(page, { title, slug });
  await save(page, "draft");
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/admin$/);
});

test("a draft stays private until it's published, then shows at once", async ({
  page,
  context,
}, testInfo) => {
  const slug = uniqueSlug(testInfo, "publish");
  const title = `Draft then publish ${slug}`;
  await openEditor(page, "/admin/posts/new");
  await fillPost(page, { title, slug, body: "Written as a draft first." });
  await save(page, "draft");

  // Requested while it's a draft, so the not-found page and a list without
  // it are what's cached. Publishing has to expire both.
  const visitor = await context.newPage();
  await expectNotFound(visitor, `/posts/${slug}`);
  await visitor.goto("/");
  await expect(visitor.getByRole("link", { name: title })).toHaveCount(0);

  await page.getByRole("radio", { name: "Publish now" }).check();
  await save(page, "published");

  await visitor.goto(`/posts/${slug}`);
  await expect(
    visitor.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
  await expect(visitor.getByText("Written as a draft first.")).toBeVisible();
  await visitor.goto("/");
  await expect(visitor.getByRole("link", { name: title })).toBeVisible();
});

test("renaming a published post's slug moves its page", async ({
  page,
  request,
}, testInfo) => {
  const oldSlug = uniqueSlug(testInfo, "rename-from");
  const newSlug = uniqueSlug(testInfo, "rename-to");
  const title = `Renamed ${oldSlug}`;
  const post = await createPost(request, env, {
    slug: oldSlug,
    title,
    summary: "Renamed by an E2E spec.",
    body_md: "About to move.",
    published_at: new Date(Date.now() - 60_000).toISOString(),
    tags: [],
  });

  // Cached under the old slug before the rename.
  await page.goto(`/posts/${oldSlug}`);
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();

  await openEditor(page, `/admin/posts/${post.id}`);
  await field(page, "Slug").fill(newSlug);
  await expect(
    page.getByText(
      `This post is published: changing its slug breaks links to /posts/${oldSlug}.`,
    ),
  ).toBeVisible();
  await save(page, "published");

  await expectNotFound(page, `/posts/${oldSlug}`);
  await page.goto(`/posts/${newSlug}`);
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
});

test("a slug another post uses is refused beside the field", async ({
  page,
}, testInfo) => {
  await openEditor(page, "/admin/posts/new");
  await fillPost(page, {
    title: `Slug clash ${uniqueSlug(testInfo, "clash")}`,
    slug: CODE_POST.slug,
  });
  await page.getByRole("button", { name: "Save" }).click();

  await expect(
    page.getByText("Another post already uses this slug."),
  ).toBeVisible();
  await expect(field(page, "Slug")).toHaveAttribute("aria-invalid", "true");
  await expect(page).toHaveURL(/\/admin\/posts\/new$/);
});

test("preview renders the body as the post page will", async ({
  page,
}, testInfo) => {
  const slug = uniqueSlug(testInfo, "preview");
  const title = `Preview ${slug}`;
  await openEditor(page, "/admin/posts/new");
  await fillPost(page, { title, slug, body: "Before the code." });
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Insert" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Code block" }).click();
  await page.keyboard.type("func main() {}");
  await page.getByRole("textbox", { name: "Code language" }).fill("go");

  await page.getByRole("tab", { name: "Preview" }).click();
  const preview = page.getByRole("article");
  await expect(
    preview.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
  await expect(preview.getByText("Before the code.")).toBeVisible();
  const code = preview.locator("pre.chroma");
  await expect(code).toContainText("func main() {}");
  await expect(code.locator("span.kd", { hasText: "func" })).toBeVisible();

  // Back to writing: the editor was hidden, not unmounted, so the text stays.
  await page.getByRole("tab", { name: "Write" }).click();
  await expect(page.getByRole("textbox", { name: "Body" })).toContainText(
    "Before the code.",
  );
});

test("tags added and removed in the editor are the ones published", async ({
  page,
}, testInfo) => {
  const slug = uniqueSlug(testInfo, "tags");
  await openEditor(page, "/admin/posts/new");
  await fillPost(page, { title: `Tagged ${slug}`, slug });

  // A combobox, not a textbox: it has a datalist of existing tags.
  const tags = page.getByRole("combobox", { name: "Tags" });
  await tags.fill("Alpha E2E");
  await tags.press("Enter");
  // A comma commits too, typed or pasted.
  await tags.fill("Beta E2E,Gamma E2E,");
  await page.getByRole("button", { name: "Remove Gamma E2E" }).click();
  await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(2);

  await page.getByRole("radio", { name: "Publish now" }).check();
  await save(page, "published");

  await page.goto(`/posts/${slug}`);
  await expect(
    page.getByRole("list", { name: "Tags" }).getByRole("listitem"),
  ).toHaveText(["Alpha E2E", "Beta E2E"]);
});

test("a saved edit is on the post after leaving and coming back", async ({
  page,
  request,
}, testInfo) => {
  const slug = uniqueSlug(testInfo, "revisit");
  const title = `Revisit ${slug}`;
  const post = await createPost(request, env, {
    slug,
    title,
    summary: "Edited, then revisited.",
    body_md: "Before the edit.",
    published_at: null,
    tags: [],
  });
  await openEditor(page, `/admin/posts/${post.id}`);
  await page.getByRole("textbox", { name: "Body" }).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("After the edit.");
  await save(page, "draft");

  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.getByRole("link", { name: title, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/posts/${post.id}$`));
  await expect(page.getByRole("textbox", { name: "Body" })).toContainText(
    "After the edit.",
  );
  await expect(field(page, "Title")).toHaveValue(title);
});

test("saving over a newer save shows the conflict", async ({
  page,
  context,
  request,
}, testInfo) => {
  const slug = uniqueSlug(testInfo, "conflict");
  const post = await createPost(request, env, {
    slug,
    title: `Conflict ${slug}`,
    summary: "Edited in two tabs.",
    body_md: "Two tabs.",
    published_at: null,
    tags: [],
  });
  const other = await context.newPage();
  await openEditor(page, `/admin/posts/${post.id}`);
  await openEditor(other, `/admin/posts/${post.id}`);

  await field(page, "Title").fill(`First tab ${slug}`);
  await save(page, "draft");

  await field(other, "Title").fill(`Second tab ${slug}`);
  await other.getByRole("button", { name: "Save" }).click();
  await expect(
    other.getByText(
      "This post changed since you opened it, maybe in another tab. Copy your changes, reload, and apply them again.",
    ),
  ).toBeVisible();
  await expect(other.getByRole("status")).toHaveCount(0);
});

test("the toolbar stays in view at the end of a long post", async ({
  page,
  request,
}, testInfo) => {
  const slug = uniqueSlug(testInfo, "long");
  const paragraphs = Array.from(
    { length: 80 },
    (_, i) => `Paragraph ${i + 1} of a long post.`,
  );
  const post = await createPost(request, env, {
    slug,
    title: `Long ${slug}`,
    summary: "A long post for the sticky toolbar.",
    body_md: paragraphs.join("\n\n"),
    published_at: null,
    tags: [],
  });

  await openEditor(page, `/admin/posts/${post.id}`);
  const last = page
    .getByRole("textbox", { name: "Body" })
    .getByText("Paragraph 80 of a long post.");
  await last.scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(scrolled).toBeGreaterThan(1000);

  const bold = page.getByRole("button", { name: "Bold", exact: true });
  await expect(bold).toBeInViewport();
  // Click into the line and select it with the keyboard. selectText()
  // focuses the editor first, which scrolls the page up to its top.
  await last.click({ position: { x: 2, y: 2 } });
  const box = (await bold.boundingBox())!;
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+End");
  // ProseMirror takes in a selection the browser makes on selectionchange,
  // which fires asynchronously. On a busy CI runner a click right after
  // Shift+End beat it, and Bold applied to an empty selection. So wait for
  // the editor's own selection (Tiptap puts the editor on its element).
  await page.waitForFunction(() => {
    const body = document.querySelector<
      HTMLElement & {
        editor?: { state: { selection: { from: number; to: number } } };
      }
    >('[aria-label="Body"]');
    const selection = body?.editor?.state.selection;
    return selection !== undefined && selection.to > selection.from;
  });
  // A mouse click where the button is on screen, as a person clicks it.
  // Locator.click() scrolls a sticky element to its place in the page first.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(
    page.getByRole("textbox", { name: "Body" }).locator("strong"),
  ).toHaveCount(1);
  // Using the toolbar didn't need a scroll back up.
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);

  // Moving up line by line scrolls each line into view below the toolbar,
  // not under it.
  const barBottom = await bold.evaluate(
    (button) => button.parentElement!.getBoundingClientRect().bottom,
  );
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("ArrowUp");
    const lineTop = await page.evaluate(
      () =>
        getSelection()!
          .anchorNode!.parentElement!.closest("p")!
          .getBoundingClientRect().top,
    );
    expect(lineTop).toBeGreaterThanOrEqual(barBottom);
  }
});

test("the toolbar menus set a heading and insert a divider", async ({
  page,
}, testInfo) => {
  const slug = uniqueSlug(testInfo, "menus");
  await openEditor(page, "/admin/posts/new");
  await fillPost(page, { title: `Menus ${slug}`, slug, body: "A section" });
  const body = page.getByRole("textbox", { name: "Body" });

  // From the keyboard: open with ArrowDown, move, choose with Enter.
  const textStyle = page.getByRole("button", { name: "Text style" });
  await textStyle.focus();
  await page.keyboard.press("ArrowDown");
  await expect(
    page.getByRole("menuitemradio", { name: "Normal text" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(body.locator("h2")).toHaveText("A section");
  await expect(textStyle).toContainText("Heading 2");

  // Escape closes a menu without choosing.
  await textStyle.click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(textStyle).toBeFocused();

  // Tab closes a menu and moves on to the next control, not back to the
  // top of the page.
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Bold", exact: true }),
  ).toBeFocused();

  // With the mouse, typing carries on in the editor afterwards.
  await body.getByText("A section").click();
  await page.keyboard.press("End");
  await page.getByRole("button", { name: "Insert" }).click();
  await page.getByRole("menuitem", { name: "Divider" }).click();
  await page.keyboard.type("After the divider.");
  await expect(body.locator("hr")).toHaveCount(1);
  await expect(body.getByText("After the divider.")).toBeVisible();

  await page.getByRole("radio", { name: "Publish now" }).check();
  await save(page, "published");
  await page.goto(`/posts/${slug}`);
  const article = page.getByRole("article");
  await expect(
    article.getByRole("heading", { level: 2, name: "A section" }),
  ).toBeVisible();
  await expect(article.locator("hr")).toHaveCount(1);
  await expect(article.getByText("After the divider.")).toBeVisible();
});

test("inline code in the editor has a background and no backticks", async ({
  page,
  request,
}, testInfo) => {
  const slug = uniqueSlug(testInfo, "inline-code");
  const post = await createPost(request, env, {
    slug,
    title: `Inline code ${slug}`,
    summary: "Inline code in the editor.",
    body_md: "Call `includes(:posts)` first.",
    published_at: null,
    tags: [],
  });

  await openEditor(page, `/admin/posts/${post.id}`);
  const inline = page
    .getByRole("textbox", { name: "Body" })
    .locator("code", { hasText: "includes(:posts)" });
  const style = await inline.evaluate((el) => ({
    before: getComputedStyle(el, "::before").content,
    background: getComputedStyle(el).backgroundColor,
  }));
  expect(style.before).toBe("none");
  expect(style.background).not.toBe("rgba(0, 0, 0, 0)");
});

test("Tab indents code in a code block, and Escape then Tab moves on", async ({
  page,
}, testInfo) => {
  const slug = uniqueSlug(testInfo, "code-tab");
  await openEditor(page, "/admin/posts/new");
  await fillPost(page, { title: `Code tab ${slug}`, slug, body: "Code:" });
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Insert" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Code block" }).click();
  await page.getByRole("textbox", { name: "Code language" }).fill("go");
  const body = page.getByRole("textbox", { name: "Body" });
  const block = body.locator("pre");
  await block.click();

  await page.keyboard.type("func main() {");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type('fmt.Println("hi")');
  // Enter keeps the tab; Shift+Tab takes it back off for the brace.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.type("}");
  const code = 'func main() {\n\tfmt.Println("hi")\n}';
  await expect(block).toHaveText(code);

  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("combobox", { name: "Tags" })).toBeFocused();

  await page.getByRole("radio", { name: "Publish now" }).check();
  await save(page, "published");
  await page.goto(`/posts/${slug}`);
  const published = page.getByRole("article").locator("pre.chroma");
  await expect(published).toHaveText(code);
  expect(await published.evaluate((el) => getComputedStyle(el).tabSize)).toBe(
    "4",
  );
});
