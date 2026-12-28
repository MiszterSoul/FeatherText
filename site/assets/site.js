(() => {
  "use strict";

  if (window.__featherTextSiteLoaded) return;
  window.__featherTextSiteLoaded = true;

  const demoInput = document.getElementById("demo-editor");
  const samples = Object.freeze({
    note: demoInput.defaultValue,
    announcement:
      "<h2>Something good is coming</h2>" +
      "<p>Share a clear opening with your audience. <strong>Put the important part first.</strong></p>" +
      "<ul><li>What is changing?</li><li>Who is it for?</li><li>What happens next?</li></ul>",
    brief:
      "<h2>Project brief</h2>" +
      "<p><strong>Goal:</strong> Give the team one place to capture the plan.</p>" +
      "<blockquote>Keep the message simple enough to act on.</blockquote>" +
      "<p>Use headings, lists, and links to shape the details.</p>",
    field:
      "<h2>Greenhouse log</h2>" +
      "<p>Take one reading per 6 m<sup>2</sup> plot.</p>" +
      "<table><caption>Noon readings</caption>" +
      '<thead><tr><th scope="col">Plot</th><th scope="col">CO<sub>2</sub> (ppm)</th></tr></thead>' +
      '<tbody><tr><th scope="row">North</th><td>420</td></tr>' +
      '<tr><th scope="row">South</th><td>435</td></tr></tbody></table>',
  });
  let activeSample = "note";

  const copyStatus = document.getElementById("copy-status");
  const demoState = document.getElementById("demo-state");
  const demoOutput = document.getElementById("demo-html-output");
  const demoControls = document.getElementById("demo-controls");
  const demoPresets = document.getElementById("demo-presets");
  const toolbarHint = document.getElementById("demo-toolbar-hint");
  const themeSelect = document.getElementById("demo-theme");
  const languageSelect = document.getElementById("demo-language");
  const resetButton = document.getElementById("demo-reset");
  const footerVersion = document.getElementById("site-version");
  const sampleButtons = [...document.querySelectorAll("[data-demo-sample]")];
  let demoEditor = null;

  function selectAndCopy(element) {
    const selection = window.getSelection();
    if (!selection) return false;
    const range = document.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    if (copied) selection.removeAllRanges();
    return copied;
  }

  document.querySelectorAll("[data-copy-target]").forEach((button) => {
    button.disabled = false;
    button.addEventListener("click", async () => {
      const target = document.getElementById(button.dataset.copyTarget || "");
      if (!target) return;
      let copied;
      try {
        if (!navigator.clipboard?.writeText)
          throw new Error("Clipboard API unavailable");
        await navigator.clipboard.writeText(target.textContent.trim());
        copied = true;
      } catch {
        copied = selectAndCopy(target);
      }
      copyStatus.textContent = copied
        ? "Install command copied."
        : "Use your browser’s copy command to copy the selected text.";
    });
  });

  function sourcePreview(html) {
    if (demoOutput) demoOutput.textContent = html;
  }

  function usesRepositorySitePath() {
    const parts = window.location.pathname.split("/").filter(Boolean);
    const last = parts.at(-1) || "";
    const previous = parts.at(-2) || "";
    return last === "site" || (last === "index.html" && previous === "site");
  }

  function showToolbarHint() {
    const toolbar = demoEditor.toolbar;
    toolbarHint.hidden =
      !toolbar.clientWidth || toolbar.scrollWidth <= toolbar.clientWidth;
  }

  function loadStylesheet(url) {
    return new Promise((resolve, reject) => {
      const existing = Array.from(document.styleSheets).find(
        (sheet) => sheet.href === url.href,
      );
      if (existing) {
        resolve();
        return;
      }
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = url.href;
      link.addEventListener("load", resolve, { once: true });
      link.addEventListener(
        "error",
        () => reject(new Error(`Unable to load ${url.href}`)),
        { once: true },
      );
      document.head.appendChild(link);
    });
  }

  function loadScript(url) {
    if (window.FeatherText) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = url.href;
      script.addEventListener("load", resolve, { once: true });
      script.addEventListener(
        "error",
        () => reject(new Error(`Unable to load ${url.href}`)),
        { once: true },
      );
      document.head.appendChild(script);
    });
  }

  function initializeDemo() {
    if (!window.FeatherText)
      throw new Error(
        "FeatherText global was not created by the generated bundle.",
      );

    [demoEditor] = window.FeatherText.init("#demo-editor", {
      theme: themeSelect?.value || "dark",
      language: languageSelect?.value || "en",
      ariaLabel: "FeatherText live demo editor",
      sourceAriaLabel: "FeatherText live demo source editor",
      sanitizePaste: true,
      linkOnPaste: true,
      minHeight: 300,
      maxHeight: 420,
      toolbar: [
        "format",
        "bold",
        "italic",
        "underline",
        "strikethrough",
        "superscript",
        "subscript",
        "|",
        "forecolor",
        "backcolor",
        "|",
        "link",
        "blockquote",
        "image",
        "table",
        "|",
        "ul",
        "ol",
        "|",
        "undo",
        "redo",
        "find",
        "|",
        "source",
        "fullscreen",
      ],
      onChange(html) {
        sourcePreview(html);
      },
    });

    sourcePreview(demoEditor.getHTML());
    demoPresets.disabled = false;
    demoControls.disabled = false;
    resetButton.disabled = false;
    showToolbarHint();
    const toolbarSize = new ResizeObserver(showToolbarHint);
    toolbarSize.observe(demoEditor.wrapper);
    for (const link of document.querySelectorAll('a[href="#demo"]')) {
      link.addEventListener("click", () => {
        requestAnimationFrame(() => demoEditor.activeSurface().focus({ preventScroll: true }));
      });
    }

    const rawVersion = window.FeatherText.version;
    if (/^\d+\.\d+\.\d+$/.test(rawVersion)) {
      const downloads = "https://github.com/MiszterSoul/FeatherText/releases/download";
      document.getElementById("install-title").textContent =
        `Install v${rawVersion} from GitHub with npm`;
      document.getElementById("install-command").textContent =
        `npm install ${downloads}/v${rawVersion}/misztersoul-feathertext-${rawVersion}.tgz`;
    }
    const version =
      rawVersion && rawVersion !== "0.0.0-dev"
        ? `v${rawVersion}`
        : "development build";
    footerVersion.textContent = `FeatherText · ${version}`;
    demoState.textContent = `Live editor ready · ${version}`;
    demoState.classList.add("is-ready");

    themeSelect.addEventListener("change", () => {
      demoEditor.setTheme(themeSelect.value);
      demoState.textContent = `Theme set to ${themeSelect.selectedOptions[0].textContent}.`;
    });

    languageSelect.addEventListener("change", () => {
      demoEditor.setLanguage(languageSelect.value);
      showToolbarHint();
      demoState.textContent = languageSelect.value === "hu"
        ? "Editor interface switched to Hungarian."
        : "Editor interface switched to English.";
    });

    for (const button of sampleButtons) {
      button.addEventListener("click", () => {
        const sample = button.dataset.demoSample;
        if (!Object.hasOwn(samples, sample)) return;
        activeSample = sample;
        for (const option of sampleButtons)
          option.setAttribute(
            "aria-pressed",
            String(option.dataset.demoSample === sample),
          );
        demoEditor.setHTML(samples[sample]);
        demoState.textContent = `${button.textContent} loaded.`;
      });
    }

    resetButton.addEventListener("click", () => {
      demoEditor.setHTML(samples[activeSample]);
      demoState.textContent = "Content reset to the selected sample.";
    });
  }

  demoState.textContent = "Loading the live editor…";
  sourcePreview(demoInput.value);
  demoInput.addEventListener("input", () => sourcePreview(demoInput.value));

  const distBase = usesRepositorySitePath() ? "../dist/" : "./dist/";
  const styleURL = new URL(`${distBase}feathertext.css`, window.location.href);
  const scriptURL = new URL(
    `${distBase}feathertext.min.js`,
    window.location.href,
  );

  Promise.all([loadStylesheet(styleURL), loadScript(scriptURL)])
    .then(initializeDemo)
    .catch((error) => {
      if (demoState) {
        demoState.textContent =
          "Demo unavailable: build the generated distribution assets and serve the site over HTTP.";
        demoState.classList.add("is-error");
      }
      console.error("[FeatherText site]", error);
    });
})();
