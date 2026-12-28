import { test, expect } from "@playwright/test";
import { initializeEditors, loadBuiltFixture } from "../helpers/editor-fixture.mjs";

test("the table dialog creates an escaped caption and real header cells", async ({ page }) => {
  await loadBuiltFixture(page);
  await initializeEditors(page, "#editor", { toolbar: ["table", "source"] });
  await page.getByRole("button", { name: "Insert Table" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Rows", { exact: true }).fill("2");
  await dialog.getByLabel("Columns", { exact: true }).fill("3");
  const caption = "First <em>batch</em> & sample";
  await dialog.getByLabel("Caption (optional)").fill(caption);
  await dialog.getByLabel("Use first row as headers").check();
  await dialog.getByLabel("Use first column as headers").check();
  await dialog.getByRole("button", { name: "Insert", exact: true }).click();
  const table = page.locator(".feather-editor table");
  await expect(table.locator("caption")).toHaveText(caption);
  await expect(table.locator("caption em")).toHaveCount(0);
  await expect(table.locator('thead th[scope="col"]')).toHaveCount(3);
  await expect(table.locator('tbody th[scope="row"]')).toHaveCount(1);
  await expect(table.locator("tbody td")).toHaveCount(2);
  await page.getByRole("button", { name: "View Source" }).click();
  await expect(page.locator(".feather-source")).toHaveValue(/First &lt;em&gt;batch&lt;\/em&gt; &amp; sample/);
});

test("URL paste keeps inline markup, updates the form once, and can be undone", async ({ page }) => {
  await loadBuiltFixture(page, {
    body: '<form><textarea id="editor"><p>Read <strong>this</strong> guide.</p></textarea></form>',
  });
  await initializeEditors(page, "#editor", { linkOnPaste: true, historyDebounceMs: 0 });
  const result = await page.evaluate(() => {
    const [editor] = globalThis.__featherTextTest.editors;
    const inputs = [];
    editor.element.addEventListener("input", () => inputs.push(editor.element.value));
    editor.focus();
    getSelection().selectAllChildren(editor.editor.querySelector("strong"));
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", {
      value: {
        files: [],
        getData: (type) => type === "text/plain" ? "https://example.com/docs" : "",
      },
    });
    editor.editor.dispatchEvent(paste);
    return { inputs, html: editor.getHTML(), handled: paste.defaultPrevented };
  });
  expect(result.handled).toBe(true);
  expect(result.inputs).toEqual([result.html]);
  const link = page.locator(".feather-editor a");
  await expect(link).toHaveText("this");
  await expect(page.locator(".feather-editor strong")).toHaveText("this");
  await expect(link).toHaveAttribute("href", "https://example.com/docs");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await page.keyboard.press("Control+z");
  await expect(page.locator("#editor")).toHaveValue("<p>Read <strong>this</strong> guide.</p>");
});

test("selection and formatting commands stay in their own editor", async ({ page }) => {
  await loadBuiltFixture(page, {
    body: '<textarea id="a">First</textarea><textarea id="b">Second</textarea>',
  });
  await initializeEditors(page, "textarea", { toolbar: ["bold", "source"] });
  const result = await page.evaluate(() => {
    const [first, second] = globalThis.__featherTextTest.editors;
    first.selectAll();
    const outside = second.getSelectedText();
    second.exec("bold");
    const untouched = first.getHTML();
    second.setHTML("<p>Test</p>").toggleSource().selectAll();
    return { outside, untouched, selected: second.getSelectedText() };
  });
  expect(result).toEqual({ outside: "", untouched: "First", selected: "<p>Test</p>" });
});

test("keyboard users can apply a toolbar command and resume typing with undo boundaries", async ({ page }) => {
  await loadBuiltFixture(page);
  await initializeEditors(page, "#editor", { toolbar: ["bold", "source"], historyDebounceMs: 30000 });
  const surface = page.locator(".feather-editor");
  await surface.focus();
  await page.keyboard.type("Keep me");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Alt+F10");
  await page.keyboard.press("Enter");
  await expect(surface).toBeFocused();
  await expect(surface.locator("b, strong")).toHaveText("Keep me");
  await page.keyboard.press("Control+z");
  await expect(surface).toHaveText("Keep me");
  await expect(surface.locator("b, strong")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(surface).toHaveText("");
});
