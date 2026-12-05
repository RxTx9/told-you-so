import {
  decryptWithKey,
  deriveDecryptionKey,
  envelopeSaltKey,
} from "./crypto.mjs";
import { validatePayload } from "./payload.mjs";
import { createStatusSession } from "./session.mjs";
import { watchStaleness } from "./staleness.mjs";
import {
  forgetAllKeys,
  forgetOtherKeys,
  loadRememberedKey,
  readMonthPreference,
  rememberKey,
  writeMonthPreference,
} from "./storage.mjs";
import { createKeyStore, createUnlocker } from "./unlock.mjs";
import { mountStatusView } from "./view.mjs";

const elements = {
  unlockPanel: document.querySelector("#unlock-panel"),
  unlockForm: document.querySelector("#unlock-form"),
  passphrase: document.querySelector("#passphrase"),
  remember: document.querySelector("#remember-key"),
  unlockMessage: document.querySelector("#unlock-message"),
  dashboard: document.querySelector("#dashboard"),
  staleBanner: document.querySelector("#stale-banner"),
  updatedDate: document.querySelector("#updated-date"),
  viewRoot: document.querySelector("#view-root"),
  footer: document.querySelector("#data-footer"),
  forgetButton: document.querySelector("#forget-key"),
  deviceMessage: document.querySelector("#device-message"),
};

let envelopePromise;

const keys = createKeyStore({ loadRememberedKey, rememberKey, forgetOtherKeys, forgetAllKeys });

const session = createStatusSession(elements, {
  mountView: (payload) => mountStatusView(payload, {
    root: elements.viewRoot,
    updatedDate: elements.updatedDate,
  }, {
    months: readMonthPreference() ?? 4,
    onMonthsChange: writeMonthPreference,
  }),
  watchStaleness,
  forgetAllKeys: keys.forgetAllKeys,
});

async function loadEnvelope() {
  if (!envelopePromise) {
    envelopePromise = fetch(new URL("../../data.json", import.meta.url), { cache: "no-store" }).then((response) => {
      if (!response.ok) throw new Error("Encrypted data could not be loaded");
      return response.json();
    });
  }
  return envelopePromise;
}

async function parseDecryptedPayload(plaintext) {
  return validatePayload(JSON.parse(plaintext));
}

const unlocker = createUnlocker(elements, {
  session,
  keys,
  loadEnvelope,
  envelopeSaltKey,
  deriveDecryptionKey,
  decryptWithKey,
  parsePayload: parseDecryptedPayload,
});

elements.unlockForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = elements.unlockForm.querySelector("button[type=submit]");
  submit.disabled = true;
  try {
    await unlocker.unlockWithPassphrase();
  } finally {
    submit.disabled = false;
  }
});

elements.forgetButton.addEventListener("click", () => {
  void session.lock();
});

void unlocker.unlockFromDevice();
