const statusEl = document.getElementById("status");
const extensionToggle = document.getElementById("extension-toggle");

// Enforce a fixed, non-scroll popup frame across Chrome popup sizing quirks.
document.documentElement.style.width = "430px";
document.documentElement.style.overflow = "hidden";
document.body.style.width = "430px";
document.body.style.overflow = "hidden";

let extensionEnabled = false;
const DEFAULT_OFF_MIGRATION_KEY = "tcDefaultOffApplied";

/* ── Load saved settings ───────────────────────── */
chrome.storage.sync.get(
  ["extensionEnabled", DEFAULT_OFF_MIGRATION_KEY],
  (data) => {
    // One-time migration: force OFF after this update so users explicitly enable it.
    if (data[DEFAULT_OFF_MIGRATION_KEY] !== true) {
      extensionEnabled = false;
      chrome.storage.sync.set({
        extensionEnabled: false,
        [DEFAULT_OFF_MIGRATION_KEY]: true,
      });
      extensionToggle.checked = false;
      return;
    }

    if (typeof data.extensionEnabled === "boolean") {
      extensionEnabled = data.extensionEnabled;
    } else {
      // First-run default: keep extension disabled until user enables it.
      extensionEnabled = false;
      chrome.storage.sync.set({ extensionEnabled: false });
    }
    extensionToggle.checked = extensionEnabled;
  },
);

extensionToggle.addEventListener("change", () => {
  extensionEnabled = extensionToggle.checked;
  chrome.storage.sync.set(
    {
      extensionEnabled,
    },
    () => {
      showStatus(
        extensionEnabled ? "✓ Enabled and saved" : "✓ Disabled and saved",
        "success",
      );
    },
  );
});

function showStatus(msg, type) {
  statusEl.textContent = msg;
  statusEl.className = type;
  setTimeout(() => {
    statusEl.textContent = "";
    statusEl.className = "";
  }, 3000);
}
