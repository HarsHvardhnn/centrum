import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import ehealthHelper, { unwrapEhealthError } from "../../helpers/ehealthHelper";
import { useUser } from "../../context/userContext";

export const LICENSE_BLOCKED_EVENT = "cm7-license-blocked";
const CHANGED = "cm7-license-changed";

/** The limit of a service is used up: says which and how many, and lets the doctor ask for the administrator's consent. */
function LicenseDialog({ state, onClose, onSent }) {
  const [sending, setSending] = useState(false);
  const ask = async () => {
    setSending(true);
    try {
      const res = await ehealthHelper.requestLicense(state.service);
      toast.success("Prośba o zgodę została wysłana do administratora.");
      window.dispatchEvent(new Event(CHANGED));
      onSent(res?.data);
    } catch (err) {
      toast.error(unwrapEhealthError(err).message || "Nie udało się wysłać prośby.");
    } finally {
      setSending(false);
    }
  };
  return createPortal(
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/60 p-3">
      <div role="dialog" aria-label="Limit licencji" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
        <h3 className="text-base font-bold text-slate-900">Limit licencji: {state.label}</h3>
        <p className="mt-2 text-sm text-slate-700">Limit ({state.cap}) wyczerpany w tym miesiącu.</p>
        {state.pending && <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-sm font-semibold text-amber-900">Oczekuje na zgodę administratora.</p>}
        {state.rejected && !state.pending && <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 p-2 text-sm font-semibold text-rose-800">Administrator odrzucił prośbę o zgodę w tym miesiącu.</p>}
        {state.mode !== "approval" && <p className="mt-2 text-sm text-slate-700">Skontaktuj się z administratorem placówki.</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">Zamknij</button>
          {state.canRequest && (
            <button type="button" onClick={ask} disabled={sending} className="rounded-xl bg-[#0D5C46] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
              {sending ? "Wysyłam…" : state.rejected ? "Poproś ponownie" : "Poproś o zgodę"}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

async function readState(service) {
  const res = await ehealthHelper.getMyLicenses(service);
  return res?.data?.[0] || null;
}

/** Checks the limit before a module opens, so nothing is typed into a window that would then refuse it. */
export function LicenseGate({ service, onClose, children }) {
  const [state, setState] = useState(undefined);
  useEffect(() => {
    let alive = true;
    setState(undefined);
    // If the check itself fails the module opens: the server still enforces the limit.
    readState(service).then((s) => alive && setState(s)).catch(() => alive && setState(null));
    return () => { alive = false; };
  }, [service]);
  if (state === undefined) return null;
  if (state?.blocked) return <LicenseDialog state={state} onClose={onClose} onSent={setState} />;
  return children;
}

/** The same dialog when a running action is refused by the limit (eWUŚ check, drug search). */
export function LicenseBlockedHost() {
  const [state, setState] = useState(null);
  const closedAt = useRef({});
  useEffect(() => {
    const show = (event) => {
      const service = event.detail;
      // Typing in the drug search refuses every letter: once closed, the dialog stays closed for a minute.
      if (Date.now() - (closedAt.current[service] || 0) < 60000) return;
      readState(service).then((s) => s?.blocked && setState(s)).catch(() => {});
    };
    window.addEventListener(LICENSE_BLOCKED_EVENT, show);
    return () => window.removeEventListener(LICENSE_BLOCKED_EVENT, show);
  }, []);
  if (!state) return null;
  return <LicenseDialog state={state} onSent={setState} onClose={() => { closedAt.current[state.service] = Date.now(); setState(null); }} />;
}

/** On the visit: which services wait for the administrator's consent. */
export function LicensePendingNote() {
  const { user } = useUser();
  const [rows, setRows] = useState([]);
  const load = useCallback(() => {
    if (user?.role !== "doctor") return;
    ehealthHelper.getMyLicenses().then((res) => setRows((res?.data || []).filter((row) => row.blocked && (row.pending || row.rejected)))).catch(() => {});
  }, [user?.role]);
  useEffect(() => {
    load();
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, [load]);
  if (!rows.length) return null;
  return (
    <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      {rows.map((row) => (
        <p key={row.service} className="font-semibold">
          {row.label}: {row.pending ? "Oczekuje na zgodę administratora." : "Administrator odrzucił prośbę o zgodę w tym miesiącu."}
        </p>
      ))}
    </div>
  );
}
