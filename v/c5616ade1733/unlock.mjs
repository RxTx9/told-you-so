export const WRONG_PASSPHRASE_MESSAGE = "Deze wachtwoordzin heeft de gegevens niet ontgrendeld.";
export const UNREADABLE_MESSAGE = "De versleutelde gegevens konden niet worden gelezen.";
export const LOAD_FAILED_MESSAGE = "De versleutelde gegevens konden niet worden geladen.";
export const REMEMBER_FAILED_MESSAGE = "Deze browser kon de sleutel niet onthouden.";

// Device key storage whose writes (remember, forget others, forget all) run
// one at a time in call order. A Forget therefore clears the store only after
// any Remember write already in flight has landed, and a Remember started
// after a Forget lands after the clear. Reads are not queued.
export function createKeyStore({ loadRememberedKey, rememberKey, forgetOtherKeys, forgetAllKeys }) {
  let last = Promise.resolve();
  const queued = (write) => (...args) => {
    const run = last.then(() => write(...args));
    last = run.then(() => {}, () => {});
    return run;
  };
  return {
    loadRememberedKey,
    rememberKey: queued(rememberKey),
    forgetOtherKeys: queued(forgetOtherKeys),
    forgetAllKeys: queued(forgetAllKeys),
  };
}

// The two ways the page unlocks: a submitted passphrase and, at start-up, a
// key remembered on this device. Each attempt captures `session.epoch` when it
// starts and re-checks it after every await. Once a Forget (`session.lock()`)
// has advanced the epoch, the attempt stops silently: it stores no key, drops
// no other keys, opens nothing and changes no message.
//
// `keys` should come from createKeyStore and be the same store whose
// forgetAllKeys the session's lock() uses.
export function createUnlocker(elements, {
  session,
  keys,
  loadEnvelope,
  envelopeSaltKey,
  deriveDecryptionKey,
  decryptWithKey,
  parsePayload,
}) {
  const attempt = () => {
    const epoch = session.epoch;
    return () => session.epoch === epoch;
  };

  return {
    async unlockWithPassphrase() {
      const current = attempt();
      elements.unlockMessage.textContent = "";
      try {
        const envelope = await loadEnvelope();
        if (!current()) return;
        const saltKey = envelopeSaltKey(envelope);
        const key = await deriveDecryptionKey(envelope, elements.passphrase.value);
        if (!current()) return;
        let plaintext;
        try {
          plaintext = await decryptWithKey(envelope, key);
        } catch {
          if (current()) elements.unlockMessage.textContent = WRONG_PASSPHRASE_MESSAGE;
          return;
        }
        if (!current()) return;
        let payload;
        try {
          payload = await parsePayload(plaintext);
        } catch {
          if (current()) elements.unlockMessage.textContent = UNREADABLE_MESSAGE;
          return;
        }
        if (!current()) return;
        let rememberFailed = false;
        if (elements.remember.checked) {
          rememberFailed = !(await keys.rememberKey(saltKey, key));
          if (!current()) return;
        } else {
          void keys.forgetOtherKeys(saltKey);
        }
        elements.passphrase.value = "";
        session.open(payload);
        if (rememberFailed) {
          elements.deviceMessage.textContent = REMEMBER_FAILED_MESSAGE;
        }
      } catch {
        if (current()) elements.unlockMessage.textContent = LOAD_FAILED_MESSAGE;
      }
    },

    async unlockFromDevice() {
      const current = attempt();
      try {
        const envelope = await loadEnvelope();
        if (!current()) return;
        const saltKey = envelopeSaltKey(envelope);
        const key = await keys.loadRememberedKey(saltKey);
        if (!key || !current()) return;
        try {
          const plaintext = await decryptWithKey(envelope, key);
          if (!current()) return;
          const payload = await parsePayload(plaintext);
          if (!current()) return;
          void keys.forgetOtherKeys(saltKey);
          session.open(payload);
        } catch {
          if (!current()) return;
          await keys.forgetAllKeys();
          if (!current()) return;
          elements.unlockPanel.hidden = false;
          elements.unlockMessage.textContent = "";
        }
      } catch {
        if (current()) elements.unlockMessage.textContent = LOAD_FAILED_MESSAGE;
      }
    },
  };
}
