import { expect, test } from "@playwright/test";

import { initializeEditors, loadBuiltFixture } from "../helpers/editor-fixture.mjs";

async function openEditor(page, html, config = {}) {
  await loadBuiltFixture(page, {
    body: `<form><textarea id="editor" name="body">${html}</textarea></form>`,
  });
  await initializeEditors(page, "#editor", {
    toolbar: ["superscript", "subscript", "find"],
    ...config,
  });
  const surface = page.getByRole("textbox", { name: "Rich text editor" });
  await surface.focus();
  return surface;
}

async function selectText(element, start, end = start) {
  await element.evaluate((node, [from, to]) => {
    const text = node.firstChild;
    getSelection().setBaseAndExtent(text, from, text, to);
  }, [start, end]);
}

test("superscript and subscript shortcuts sync the formatted selection to the form", async ({
  page,
}) => {
  const surface = await openEditor(page, "<p>x2</p><p>H2O</p>");
  const paragraphs = surface.locator("p");
  await selectText(paragraphs.first(), 1, 2);
  await page.keyboard.press("Control+Period");
  await expect(surface.locator("sup")).toHaveText("2");
  await expect(page.getByRole("button", { name: /Superscript/ }))
    .toHaveAttribute("aria-pressed", "true");

  await selectText(paragraphs.last(), 1, 2);
  await page.keyboard.press("Meta+Comma");
  await expect(surface.locator("sub")).toHaveText("2");
  await expect(page.getByRole("button", { name: /Subscript/ }))
    .toHaveAttribute("aria-pressed", "true");
  const submitted = await page.locator("form").evaluate((form) =>
    new FormData(form).get("body"),
  );
  expect(submitted).toBe(await surface.innerHTML());
});

test("composing keystrokes leave the selection available for toolbar formatting", async ({
  page,
}) => {
  const surface = await openEditor(page, "<p>x2</p><p>H2O</p>");
  const paragraphs = surface.locator("p");
  await selectText(paragraphs.first(), 1, 2);
  const allowed = await surface.evaluate((editor) =>
    editor.dispatchEvent(new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      isComposing: true,
      ctrlKey: true,
      key: ".",
      code: "Period",
    })),
  );
  expect(allowed).toBe(true);
  await expect(surface.locator("sup")).toHaveCount(0);
  await page.getByRole("button", { name: /Superscript/ }).click();
  await expect(surface.locator("sup")).toHaveText("2");
  await selectText(paragraphs.last(), 1, 2);
  await page.getByRole("button", { name: /Subscript/ }).click();
  await expect(surface.locator("sub")).toHaveText("2");
});

test("shifted number keys start ordered and unordered lists in the current paragraph", async ({
  page,
}) => {
  const surface = await openEditor(page, "<p>First</p><p>Second</p>", {
    toolbar: ["ol", "ul"],
  });
  await selectText(surface.locator("p").first(), 1);
  await page.keyboard.press("Control+Shift+Digit7");
  await expect(surface.locator("ol > li")).toHaveText("First");
  await selectText(surface.locator("p").last(), 1);
  await page.keyboard.press("Meta+Shift+Digit8");
  await expect(surface.locator("ul > li")).toHaveText("Second");
  await expect(surface.locator("ol > li")).toHaveText("First");
});

test("Alt+F10 enters the toolbar and Escape restores the selected text", async ({
  page,
}) => {
  const surface = await openEditor(page, "<p>one two three</p>");
  await selectText(surface.locator("p"), 4, 7);
  await page.keyboard.press("Alt+F10");
  await expect(page.getByRole("button", { name: /Superscript/ })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("button", { name: /Subscript/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(surface).toBeFocused();
  expect(await page.evaluate(() => getSelection().toString())).toBe("two");
  await page.keyboard.type("TWO");
  await expect(surface).toHaveText("one TWO three");
});

test("read-only editors allow toolbar search and disable formatting and replacement", async ({
  page,
}) => {
  await openEditor(page, "one two one", { readOnly: true });
  await expect(page.getByRole("button", { name: /Superscript/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Subscript/ })).toBeDisabled();
  await page.getByRole("button", { name: /Find/ }).click();
  const dialog = page.getByRole("dialog", { name: "Find and replace" });
  const term = dialog.getByLabel("Find", { exact: true });
  await expect(term).toBeFocused();
  await term.fill("one");
  await expect(dialog.getByRole("status")).toHaveText("1 / 2");
  await expect(dialog.getByRole("button", { name: "Replace", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Replace all" })).toBeDisabled();
  await term.press("Enter");
  await expect(dialog.getByRole("status")).toHaveText("2 / 2");
  await expect(page.locator("#editor")).toHaveValue("one two one");
});

test("Tab and Shift+Tab cross table sections and the final Tab appends one undoable row", async ({
  page,
}) => {
  const html = "<table><thead><tr><th>A</th><th>B</th></tr></thead>" +
    "<tbody><tr><td>C</td><td>D</td></tr></tbody></table>";
  const surface = await openEditor(page, html, { toolbar: ["table", "undo"] });
  const cells = surface.locator("th, td");
  const expectCaretIn = async (index) => {
    await expect(surface).toBeFocused();
    const hasCaret = await cells.nth(index).evaluate((cell) => {
      const selection = getSelection();
      return selection.isCollapsed && cell.contains(selection.anchorNode);
    });
    expect(hasCaret, `Expected a caret in cell ${index + 1}`).toBe(true);
  };
  await selectText(cells.nth(1), 0);
  await page.keyboard.press("Tab");
  await expectCaretIn(2);
  await page.keyboard.press("Shift+Tab");
  await expectCaretIn(1);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expectCaretIn(3);
  await expect(page.locator("#editor")).toHaveValue(html);
  await page.keyboard.press("Tab");
  await expect(surface.locator("tbody tr")).toHaveCount(2);
  await expect(surface.locator("tbody tr").last().locator("td")).toHaveText(["", ""]);
  await expectCaretIn(4);
  await expect(page.locator("#editor")).toHaveValue(await surface.innerHTML());
  await page.keyboard.press("Control+z");
  await expect(surface.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("#editor")).toHaveValue(html);
});
