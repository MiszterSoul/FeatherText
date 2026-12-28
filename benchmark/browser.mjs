import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium, firefox, webkit } from "@playwright/test";

const { values } = parseArgs({
  options: {
    baseline: { type: "string" },
    engine: { type: "string", default: "chromium" },
    samples: { type: "string", default: "9" },
  },
});
const engine = { chromium, firefox, webkit }[values.engine];
const samples = Number(values.samples);
if (!engine?.launch || !Number.isInteger(samples) || samples < 1)
  throw new Error("Choose chromium, firefox or webkit and a positive sample count.");

// Compare built files in one page, alternating run order to limit warm-up bias.
const directories = values.baseline ? [values.baseline, "dist"] : ["dist"];
const browser = await engine.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 } });
  await page.setContent("<!doctype html><html><body></body></html>");
  const reports = [];
  for (const dir of directories) {
    await page.addStyleTag({ content: await readFile(path.join(dir, "feathertext.min.css"), "utf8") });
    await page.addScriptTag({ content: await readFile(path.join(dir, "feathertext.min.js"), "utf8") });
    const version = await page.evaluate(() => {
      globalThis.editors ??= [];
      globalThis.editors.push(globalThis.FeatherText);
      return globalThis.FeatherText.version;
    });
    reports.push({ version, timings: {} });
  }
  for (let run = -2; run < samples; run++) {
    const order = directories.map((_, i) => i);
    if (run % 2) order.reverse();
    for (const index of order) {
      const results = await page.evaluate(measure, index);
      if (run < 0) continue;
      for (const [name, result] of Object.entries(results))
        (reports[index].timings[name] ??= []).push(result);
    }
  }
  for (const report of reports) {
    report.medians = {};
    report.p95 = {};
    for (const [name, times] of Object.entries(report.timings)) {
      const sorted = [...times].sort((a, b) => a - b);
      const middle = Math.floor(samples / 2);
      report.medians[name] = samples % 2
        ? sorted[middle]
        : (sorted[middle - 1] + sorted[middle]) / 2;
      report.p95[name] = sorted[Math.ceil(samples * 0.95) - 1];
    }
  }
  console.log(JSON.stringify({
    engine: values.engine, browser: browser.version(), samples, warmup: 2,
    units: "ms", reports,
  }, null, 2));
} finally {
  await browser.close();
}

function measure(index) {
  [...document.styleSheets].forEach((sheet, i) => { sheet.disabled = i !== index; });
  const Editor = globalThis.editors[index];
  const field = () => document.body.appendChild(document.createElement("textarea"));
  const times = {};
  // Include synchronous layout, without attributing the previous step's work
  // to the next one. This does not measure paint or end-to-end input latency.
  const time = (name, action) => {
    document.body.getBoundingClientRect();
    const start = performance.now();
    action();
    document.body.getBoundingClientRect();
    times[name] = Number((performance.now() - start).toFixed(3));
  };

  const editors = [];
  time("initialize10", () => {
    for (let i = 0; i < 10; i++) editors.push(new Editor(field()));
  });
  time("switchThemes10", () => {
    for (const editor of editors) editor.setTheme("ocean");
  });
  for (const editor of editors) editor.destroy();
  document.body.replaceChildren();

  const editor = new Editor(field(), { toolbar: [], historyDebounceMs: 1000, countDebounceMs: 1000 });
  const html = "<p>One <strong>small</strong> phrase per row.</p>".repeat(500);
  editor.setHTML(html);
  const node = editor.editor.lastChild.lastChild;
  const event = new Event("input", { bubbles: true });
  time("input50", () => {
    for (let i = 0; i < 50; i++) {
      node.data = " phrase per row " + i;
      editor.editor.dispatchEvent(event);
    }
  });
  editor.flushHistory();
  if (editor.find("small").total !== 500) throw new Error("Unexpected match count");
  time("findNext30", () => {
    for (let i = 0; i < 30; i++) editor.findNext();
  });
  editor.setHTML("hello ".repeat(4000));
  time("replace4000", () => {
    if (editor.replaceAll("hello", "hi") !== 4000) throw new Error("Unexpected replacement count");
  });
  editor.setHTML(html.repeat(4));
  const options = { focus: false, history: false };
  time("openSource", () => editor.setSourceMode(true, options));
  time("editSource", () => {
    editor.source.value = editor.source.value.replace("small", "large");
    editor.highlightSource();
  });
  if (editor.codeOverlay.textContent !== editor.source.value) throw new Error("Source overlay mismatch");
  time("closeSource", () => editor.setSourceMode(false, options));
  editor.destroy();
  document.body.replaceChildren();
  return times;
}
