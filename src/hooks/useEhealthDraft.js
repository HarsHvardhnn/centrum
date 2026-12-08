import { useCallback, useEffect, useRef, useState } from "react";
import ehealthHelper from "../helpers/ehealthHelper";

const SAVE_AFTER_MS = 1200;

/**
 * Keeps an unsent e-document form on the server while the doctor fills it, so that it survives an expired session,
 * a reload or a closed tab. Closing the window keeps it (the doctor comes back to it); sending the document or "Zacznij od nowa" deletes it; it stays on the server (this doctor only) for 24 hours, also after a sign-out.
 *
 * `dirty` says the doctor has entered something worth keeping; `restore` puts saved data back into the form.
 */
export default function useEhealthDraft({ service, visitId, enabled = true, ready = true, dirty, data, restore }) {
  const [loaded, setLoaded] = useState(false);
  const [restoredAt, setRestoredAt] = useState("");
  const timer = useRef(null);
  const asked = useRef(false);
  const stored = useRef(false);
  // What is in the form when a draft was deleted: unchanged data is not saved again.
  const ignored = useRef("");
  const json = JSON.stringify(data);
  // What the form holds right now, for the save that runs when the window closes.
  const latest = useRef({ json, dirty, enabled, visitId, loaded });
  latest.current = { json, dirty, enabled, visitId, loaded };

  useEffect(() => {
    if (!enabled || !visitId || !ready || asked.current) return;
    asked.current = true;
    ehealthHelper
      .getDraft(service, visitId)
      .then((res) => {
        if (!res?.data?.data) return;
        stored.current = true;
        restore(res.data.data);
        setRestoredAt(res.data.updatedAt);
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, [enabled, visitId, ready]);

  useEffect(() => {
    if (!enabled || !visitId || !loaded || !dirty || json === ignored.current) return undefined;
    timer.current = setTimeout(() => {
      ehealthHelper.saveDraft(service, visitId, JSON.parse(json)).then(() => { stored.current = true; }).catch(() => {});
    }, SAVE_AFTER_MS);
    return () => clearTimeout(timer.current);
  }, [json, loaded, dirty, enabled, visitId]);

  // Whatever was typed in the last moments is saved at once, so closing the window right after typing loses nothing.
  const keep = useCallback(() => {
    clearTimeout(timer.current);
    const now = latest.current;
    if (!now.enabled || !now.visitId || !now.loaded || !now.dirty || now.json === ignored.current) return;
    stored.current = true;
    ehealthHelper.saveDraft(service, now.visitId, JSON.parse(now.json)).catch(() => {});
  }, [service]);

  // The window disappears without a click on its close button (the visit card is left): the same save.
  useEffect(() => () => keep(), [keep]);

  const discard = useCallback(() => {
    clearTimeout(timer.current);
    ignored.current = json;
    setRestoredAt("");
    if (!stored.current || !visitId) return;
    stored.current = false;
    ehealthHelper.deleteDraft(service, visitId).catch(() => {});
  }, [json, service, visitId]);

  return { restoredAt, discard, keep };
}
