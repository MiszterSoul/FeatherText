(() => {
  "use strict";

  const status = document.getElementById("autosave-status");
  const output = document.getElementById("autosave-output");
  const clearButton = document.getElementById("autosave-clear");
  const reloadButton = document.getElementById("autosave-reload");
  const controls = clearButton.closest("fieldset");

  function show(message, { error = false } = {}) {
    status.textContent = message;
    status.classList.toggle("is-error", error);
    status.classList.toggle("is-ready", !error);
  }

  function updateOutput() {
    output.textContent = JSON.stringify(
      {
        key: editor.autosaveKey,
        state: editor.autosaveState,
        html: editor.getHTML(),
      },
      null,
      2,
    );
  }

  if (!window.FeatherText) {
    show(
      "Generated bundle unavailable. Run npm run build, then serve the repository.",
      { error: true },
    );
    return;
  }

  const editor = new window.FeatherText("#autosave-editor", {
    theme: "forest",
    fancy: false,
    minHeight: 250,
    toolbar: [
      "format",
      "bold",
      "italic",
      "link",
      "|",
      "ul",
      "ol",
      "|",
      "undo",
      "redo",
      "source",
    ],
    autosave: {
      enabled: true,
      key: "feathertext:examples:autosave",
      debounce: 750,
      restore: true,
    },
    onChange() {
      updateOutput();
    },
  });

  function updateState({ state }) {
    updateOutput();
    if (state === "error") {
      show("Autosave could not use this browser’s draft storage.", {
        error: true,
      });
    } else if (state === "cleared") {
      show("Saved draft cleared from this browser.");
    }
  }

  show("Autosave is active.");
  updateState({ state: editor.autosaveState });
  editor.on("autosavestate", updateState);

  controls.disabled = false;
  clearButton.addEventListener("click", () => editor.clearSavedDraft());
  reloadButton.addEventListener("click", () => window.location.reload());
})();
