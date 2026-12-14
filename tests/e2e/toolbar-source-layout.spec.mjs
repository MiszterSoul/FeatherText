import { expect, test } from "@playwright/test";
import { initializeEditors, loadBuiltFixture } from "../helpers/editor-fixture.mjs";

test("color buttons align and remain reachable inside a narrow host", async ({ page }) => {
  await loadBuiltFixture(page, {
    body: '<main style="width: 290px"><textarea id="editor">A short note</textarea></main>',
  });
  await initializeEditors(page, "#editor", {
    language: "hu",
    toolbar: ["bold", "italic", "forecolor", "backcolor", "|", "ul", "ol", "source"],
  });
  const bar = page.locator(".feather-toolbar");
  const layout = await bar.evaluate((el) => {
    const buttons = [...el.querySelectorAll("button")].map((button) => button.getBoundingClientRect());
    return {
      scrollable: el.scrollWidth > el.clientWidth,
      inside: el.clientWidth <= 290,
      separated: buttons.every((rect, i) => !i || rect.left >= buttons[i - 1].right),
      size: Math.min(...buttons.map(({ width, height }) => Math.min(width, height))),
      centers: buttons.map(({ y, height }) => y + height / 2),
    };
  });
  expect(layout.scrollable && layout.inside && layout.separated).toBe(true);
  expect(layout.size).toBeGreaterThanOrEqual(24);
  expect(Math.max(...layout.centers) - Math.min(...layout.centers)).toBeLessThan(1);
  await page.evaluate(() => globalThis.__featherTextTest.editors[0].hideButton("italic"));
  const bold = bar.locator('[data-command="bold"]');
  await bold.focus();
  await bold.press("ArrowRight");
  await expect(bar.locator(".feather-color-trigger").first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(bar.locator('[data-command="source"]')).toBeInViewport();
});

test("source text, highlighting and line numbers stay aligned through scrolling", async ({ page }) => {
  await loadBuiltFixture(page);
  await initializeEditors(page, "#editor", {
    theme: "light",
    toolbar: ["bold", "source", "fullscreen"],
    startInSource: true,
    minHeight: 100,
    sourceRows: 5,
  });
  const source = page.locator(".feather-source");
  const text = '<p class="copy" data-id="7">Title</p>\n'.repeat(60);
  await source.fill(text);
  await expect.poll(() => page.locator(".feather-code").textContent()).toBe(text);
  await expect(page.locator('[data-command="bold"]')).toBeDisabled();
  await expect(page.locator('[data-command="source"]')).toHaveAttribute("aria-pressed", "true");
  const metrics = await page.evaluate(() => {
    const { source, codeOverlay, sourceGutter } = globalThis.__featherTextTest.editors[0];
    source.scrollTop = source.scrollHeight;
    return [source, codeOverlay, sourceGutter].map((el) => {
      const style = getComputedStyle(el);
      return [style.fontFamily, style.fontSize, style.lineHeight, style.paddingTop, el.getBoundingClientRect().top];
    });
  });
  expect(metrics[1]).toEqual(metrics[0]);
  expect(metrics[2]).toEqual(metrics[0]);
  await expect.poll(() => page.evaluate(() => {
    const { source, codeOverlay, sourceGutter } = globalThis.__featherTextTest.editors[0];
    return source.scrollTop > 0 && codeOverlay.scrollTop === source.scrollTop &&
      sourceGutter.scrollTop === source.scrollTop;
  })).toBe(true);
  await source.press("Escape");
  await expect(page.locator(".feather-source-toolbar select")).toBeFocused();
});
