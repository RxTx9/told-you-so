export const FORGOTTEN_MESSAGE = "De opgeslagen sleutel is van dit apparaat verwijderd.";
export const STORAGE_FAILED_MESSAGE = "Deze browser heeft geen toegang tot de apparaatgegevens.";

function checkedText(generatedAt) {
  return new Intl.DateTimeFormat("nl-NL", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Amsterdam",
    hourCycle: "h23",
  }).format(new Date(generatedAt));
}

function dataDate(value) {
  return new Intl.DateTimeFormat("nl-NL", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
}

// The decrypted dashboard's lifetime on the page.
//
// `open(payload)` shows the dashboard: the footer, the staleness watch and the
// view that `mountView(payload)` mounts (it must return `{ unmount }`).
// Opening again replaces the previous view and watch instead of adding to them.
//
// `lock()` is "Forget on this device": it tears the dashboard down (view
// unmounted, watch stopped, rendered text cleared, no reference to the payload
// kept), shows an empty unlock form, and forgets every remembered key. The page
// locks whether or not device storage could be cleared; the unlock form then
// says which happened. Resolves with whether the keys were forgotten.
//
// `epoch` counts locks. `lock()` advances it before anything else, so an
// unlock that captured an earlier epoch knows it was overtaken by a Forget.
export function createStatusSession(elements, { mountView, watchStaleness, forgetAllKeys }) {
  let view = null;
  let stopStalenessWatch = () => {};
  let epoch = 0;

  function close() {
    stopStalenessWatch();
    stopStalenessWatch = () => {};
    const mounted = view;
    view = null;
    mounted?.unmount();
    elements.staleBanner.hidden = true;
    elements.updatedDate.textContent = "";
    elements.footer.textContent = "";
    elements.deviceMessage.textContent = "";
  }

  return {
    get isOpen() {
      return view !== null;
    },

    get epoch() {
      return epoch;
    },

    open(payload) {
      close();
      const { generated_at: generatedAt, latest_date: latestDate } = payload.meta;
      elements.updatedDate.textContent = new Intl.DateTimeFormat("nl-NL", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(new Date(`${latestDate}T00:00:00Z`));
      elements.footer.textContent = `Gegevens t/m ${dataDate(latestDate)} · gecontroleerd ${checkedText(generatedAt)}`;
      stopStalenessWatch = watchStaleness(generatedAt, (stale) => {
        elements.staleBanner.hidden = !stale;
      });
      view = mountView(payload);
      elements.dashboard.hidden = false;
      elements.unlockPanel.hidden = true;
    },

    async lock() {
      epoch += 1;
      close();
      elements.dashboard.hidden = true;
      elements.passphrase.value = "";
      elements.remember.checked = false;
      elements.unlockMessage.textContent = "";
      elements.unlockPanel.hidden = false;
      let forgotten = false;
      try {
        forgotten = (await forgetAllKeys()) === true;
      } catch {
        forgotten = false;
      }
      // An unlock that finished while storage was being cleared owns the page now.
      if (view === null) {
        elements.unlockMessage.textContent = forgotten ? FORGOTTEN_MESSAGE : STORAGE_FAILED_MESSAGE;
      }
      return forgotten;
    },
  };
}
