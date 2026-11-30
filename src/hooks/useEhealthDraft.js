import { useCallback, useEffect, useRef, useState } from "react";
import ehealthHelper from "../helpers/ehealthHelper";

const SAVE_AFTER_MS = 1200;

/**
 * Keeps an unsent e-document form on the server while the doctor fills it, so that it survives an expired session,
 * a reload or a closed tab. Closing the window on purpose, or sending the document, deletes it.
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

  const discard = useCallback(() => {
    clearTimeout(timer.current);
    ignored.current = json;
    setRestoredAt("");
    if (!stored.current || !visitId) return;
    stored.current = false;
    ehealthHelper.deleteDraft(service, visitId).catch(() => {});
  }, [json, service, visitId]);

  return { restoredAt, discard };
}
