import { Buffer } from "node:buffer";

import { expect, test } from "@playwright/test";

import {
  editorWrapper,
  initializeEditors,
  loadBuiltFixture,
} from "../helpers/editor-fixture.mjs";

test.describe("media, tables, and lifecycle", () => {
  test("the image upload hook inserts its safe data-free URL result", async ({
    page,
  }) => {
    await loadBuiltFixture(page, {
      body: `
        <main>
          <label for="upload-editor">Upload editor</label>
          <textarea id="upload-editor"></textarea>
        </main>
      `,
    });
    await page.evaluate(() => {
      globalThis.__uploadObservation = null;
      const editor = new globalThis.FeatherText("#upload-editor", {
        ariaLabel: "Upload editor",
        toolbar: ["image"],
        wordCount: false,
        charCount: false,
        attribution: false,
        async imageUpload(file, instance) {
          await Promise.resolve();
          globalThis.__uploadObservation = {
            instanceMatches: instance === editor,
            name: file.name,
            size: file.size,
            type: file.type,
          };
          return {
            url: "/assets/favicon.svg",
            alt: "Uploaded safely",
          };
        },
      });
      globalThis.__featherTextTest = { editors: [editor] };
    });

    const surface = page.getByRole("textbox", {
      name: "Upload editor",
      exact: true,
    });
    await surface.click();
    await page
      .getByRole("button", { name: "Insert Image", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Insert image",
      exact: true,
    });
    const file = dialog.getByLabel("Upload image", { exact: true });
    await expect(file).toHaveAttribute("accept", "image/*");
    await file.setInputFiles({
      name: "photo.png",
      mimeType: "image/png",
      buffer: Buffer.from("playwright image fixture"),
    });
    await dialog.getByRole("button", { name: "Insert", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    const image = page.locator(".feather-editor img");
    await expect(image).toHaveAttribute("src", "/assets/favicon.svg");
    await expect(image).toHaveAttribute("alt", "Uploaded safely");
    const result = await page.evaluate(() => {
      const editor = globalThis.__featherTextTest.editors[0];
      const src = editor.editor.querySelector("img")?.getAttribute("src") || "";
      return {
        backingValue: editor.element.value,
        html: editor.getHTML(),
        observation: globalThis.__uploadObservation,
        src,
      };
    });
    expect(result.src.startsWith("data:")).toBe(false);
    expect(result.html).not.toContain("data:");
    expect(result.backingValue).toBe(result.html);
    expect(result.observation).toEqual({
      instanceMatches: true,
      name: "photo.png",
      size: Buffer.byteLength("playwright image fixture"),
      type: "image/png",
    });
  });

  test("dropping an image uploads it at the drop caret", async ({ page }) => {
    await loadBuiltFixture(page, {
      body: '<textarea id="drop-editor">beforeafter</textarea>',
    });
    await page.evaluate(() => {
      globalThis.__dropEditor = new globalThis.FeatherText("#drop-editor", {
        async imageUpload(file) {
          await Promise.resolve();
          return { url: "/dropped.png", alt: file.name };
        },
      });
      const surface = globalThis.__dropEditor.editor;
      const range = document.createRange();
      range.setStart(surface.firstChild, 6);
      range.setEnd(surface.firstChild, 7);
      const rect = range.getBoundingClientRect();
      const clientX = rect.left + 1;
      const clientY = rect.top + rect.height / 2;
      const transfer = new DataTransfer();
      transfer.items.add(new File(["image"], "drop.png", { type: "image/png" }));
      surface.dispatchEvent(
        new DragEvent("dragover", {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
          dataTransfer: transfer,
        }),
      );
      surface.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
          dataTransfer: transfer,
        }),
      );
    });
    await expect(page.locator(".feather-editor img")).toHaveAttribute(
      "src",
      "/dropped.png",
    );
    await expect(page.locator("#drop-editor")).toHaveValue(
      'before<img src="/dropped.png" alt="drop.png">after',
    );
  });

  test("image dialog inserts into an editor that has not been focused", async ({
    page,
  }) => {
    await loadBuiltFixture(page, {
      body: '<textarea id="unfocused-editor"></textarea>',
    });
    await page.evaluate(() => {
      globalThis.__unfocusedEditor = new globalThis.FeatherText(
        "#unfocused-editor",
        {
          toolbar: ["image"],
          async imageUpload() {
            return "/assets/favicon.svg";
          },
        },
      );
      void globalThis.__unfocusedEditor.insertImage();
    });
    const dialog = page.getByRole("dialog", { name: "Insert image" });
    await dialog.getByLabel("Upload image").setInputFiles({
      name: "picture.png",
      mimeType: "image/png",
      buffer: Buffer.from("image fixture"),
    });
    await dialog.getByRole("button", { name: "Insert" }).click();
    await expect(page.locator(".feather-editor img")).toHaveAttribute(
      "src",
      "/assets/favicon.svg",
    );
    await expect(page.locator("#unfocused-editor")).toHaveValue(
      '<img src="/assets/favicon.svg" alt="">',
    );
  });

  test("canceling an image dialog discards an upload that resolves later", async ({
    page,
  }) => {
    await loadBuiltFixture(page, {
      body: '<form><textarea id="cancel-upload">Keep this text</textarea></form>',
    });
    await page.evaluate(() => {
      globalThis.__cancelEditor = new globalThis.FeatherText("#cancel-upload", {
        toolbar: ["image"],
        imageUpload() {
          return new Promise((resolve) => {
            globalThis.__finishUpload = resolve;
          });
        },
      });
      globalThis.__hostSubmissions = 0;
      document.querySelector("form").addEventListener("submit", (event) => {
        event.preventDefault();
        globalThis.__hostSubmissions += 1;
      });
    });
    await page.getByRole("button", { name: "Insert Image" }).click();
    const dialog = page.getByRole("dialog", { name: "Insert image" });
    await dialog.getByLabel("Upload image").setInputFiles({
      name: "picture.png",
      mimeType: "image/png",
      buffer: Buffer.from("image fixture"),
    });
    const insert = dialog.getByRole("button", { name: "Insert", exact: true });
    await insert.click();
    await expect(dialog).toHaveAttribute("aria-busy", "true");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(editorWrapper(page)).not.toHaveClass(/feather-loading/);

    await page.evaluate(async () => {
      globalThis.__finishUpload("/late.png");
      await Promise.resolve();
    });
    await expect(page.locator(".feather-editor img")).toHaveCount(0);
    await expect(page.locator("#cancel-upload")).toHaveValue("Keep this text");
    expect(await page.evaluate(() => globalThis.__hostSubmissions)).toBe(0);
  });

  test("the table dialog inserts the requested bounded dimensions", async ({
    page,
  }) => {
    await loadBuiltFixture(page, {
      body: `
        <main>
          <label for="table-editor">Table editor</label>
          <textarea id="table-editor"><p>Before table</p></textarea>
        </main>
      `,
    });
    await initializeEditors(page, "#table-editor", {
      ariaLabel: "Table editor",
      historyDebounceMs: 0,
      toolbar: ["table", "undo"],
      tableMaxRows: 5,
      tableMaxColumns: 5,
      wordCount: false,
      charCount: false,
      attribution: false,
    });

    const surface = page.getByRole("textbox", {
      name: "Table editor",
      exact: true,
    });
    await surface.click();
    await surface.press("End");
    await page
      .getByRole("button", { name: "Insert Table", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Insert table",
      exact: true,
    });
    await dialog.getByLabel("Rows", { exact: true }).fill("2");
    await dialog.getByLabel("Columns", { exact: true }).fill("3");
    await dialog.getByRole("button", { name: "Insert", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    const table = page.locator(".feather-editor table");
    await expect(table).toHaveCount(1);
    await expect(table.locator("tr")).toHaveCount(2);
    expect(
      await table
        .locator("tr")
        .evaluateAll((rows) =>
          rows.map((row) => row.querySelectorAll("td, th").length),
        ),
    ).toEqual([3, 3]);
    await expect(page.locator("#table-editor")).toHaveValue(/<table>/);
    expect(
      await page.evaluate(() =>
        globalThis.__featherTextTest.editors[0].history.some((entry) =>
          entry.includes("<table>"),
        ),
      ),
    ).toBe(true);
  });

  test("destroy restores the textarea and the preserved value can be reinitialized", async ({
    page,
  }) => {
    await loadBuiltFixture(page, {
      body: `
        <main>
          <label for="lifecycle-editor">Lifecycle editor</label>
          <textarea id="lifecycle-editor"><p>Initial</p></textarea>
        </main>
      `,
    });
    await initializeEditors(page, "#lifecycle-editor", {
      ariaLabel: "Lifecycle editor",
      historyDebounceMs: 0,
      toolbar: ["bold"],
      wordCount: false,
      charCount: false,
      attribution: false,
    });

    const surface = page.getByRole("textbox", {
      name: "Lifecycle editor",
      exact: true,
    });
    await surface.fill("Preserved 😀");
    const preservedHTML = await page.evaluate(() => {
      const oldEditor = globalThis.__featherTextTest.editors[0];
      const html = oldEditor.getHTML();
      globalThis.__destroyedEditor = oldEditor;
      oldEditor.destroy();
      return html;
    });

    await expect(editorWrapper(page)).toHaveCount(0);
    await expect(page.locator("#lifecycle-editor")).toBeVisible();
    await expect(page.locator("#lifecycle-editor")).toHaveValue(preservedHTML);

    const reinitialized = await page.evaluate(() => {
      const nextEditor = new globalThis.FeatherText("#lifecycle-editor", {
        ariaLabel: "Lifecycle editor",
        toolbar: ["bold"],
        wordCount: false,
        charCount: false,
        attribution: false,
      });
      globalThis.__featherTextTest = { editors: [nextEditor] };
      return {
        differentInstance: nextEditor !== globalThis.__destroyedEditor,
        html: nextEditor.getHTML(),
      };
    });
    expect(reinitialized).toEqual({
      differentInstance: true,
      html: preservedHTML,
    });
    await expect(editorWrapper(page)).toHaveCount(1);
    await expect(page.locator("#lifecycle-editor")).toBeHidden();
    await expect(surface).toHaveText("Preserved 😀");

    await surface.click();
    await surface.press("End");
    await page.keyboard.type(" again");
    await expect(page.locator("#lifecycle-editor")).toHaveValue(
      /Preserved 😀 again/,
    );
  });
});
