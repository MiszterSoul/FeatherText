import { expect, test } from "@playwright/test";

test("the API example reports blocked edits and stays active after a cached page transition", async ({
  page,
}) => {
  await page.goto("/examples/api.html");
  const status = page.locator("#api-status");
  const output = page.locator("#api-output");
  const insertButton = page.getByRole("button", {
    name: "Insert source content",
  });
  await expect(status).toContainText("Editor ready");
  const initialHtml = await output.textContent();
  await page.getByRole("button", { name: "Disable editing" }).click();
  await insertButton.click();
  await expect(status).toHaveText("Enable editing to insert source content.");
  await expect(output).toHaveText(initialHtml);

  // Simulate the cached lifecycle even when the test browser disables the cache.
  await page.evaluate(() => {
    for (const type of ["pagehide", "pageshow"]) {
      window.dispatchEvent(new PageTransitionEvent(type, { persisted: true }));
    }
  });
  await page.getByRole("button", { name: "Enable editing" }).click();
  await insertButton.click();
  await expect(page.locator(".feather-editor")).toBeVisible();
  await expect(output).toContainText("Inserted through pasteIntoSource()");
  await expect(status).toHaveText("Source content inserted and synchronized.");
});

test("the autosave example inspects saved, available, restored, and cleared drafts", async ({
  page,
}) => {
  await page.goto("/examples/autosave.html");
  const output = page.locator("#autosave-output");
  const editor = page.locator(".feather-editor");
  await editor.fill("Draft from the autosave example");
  await expect(output).toContainText('"state": "saved"');

  await page.getByRole("button", { name: "Reload and test restore" }).click();
  const dialog = page.getByRole("dialog", { name: "Restore saved draft" });
  await expect(dialog).toBeVisible();
  await expect(output).toContainText('"state": "available"');
  await dialog.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(output).toContainText('"state": "restored"');
  await expect(output).toContainText("Draft from the autosave example");

  await page.getByRole("button", { name: "Clear saved draft" }).click();
  await expect(output).toContainText('"state": "cleared"');
});

test("the autosave example inspects and reports delayed storage failures", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException(
        "Test storage quota exceeded",
        "QuotaExceededError",
      );
    };
  });
  await page.goto("/examples/autosave.html");
  await page.locator(".feather-editor").fill("Draft without enough space");
  await expect(page.locator("#autosave-output")).toContainText(
    '"state": "error"',
  );
  await expect(page.locator("#autosave-status")).toContainText(
    "Autosave could not use",
  );
});
