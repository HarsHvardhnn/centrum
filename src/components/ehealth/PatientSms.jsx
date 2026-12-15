import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Smartphone, X } from "lucide-react";
import { toast } from "sonner";
import ehealthHelper, { unwrapEhealthError } from "../../helpers/ehealthHelper";
import useEhealthRuntime from "../../hooks/useEhealthRuntime";

const CHANGED = "cm7-patient-sms";
const RESEND_MS = 61 * 1000;

// Many history cards ask at once: their ids go to the server together.
const BATCH = 500;
const UNKNOWN = { available: false, reason: "Nie można sprawdzić stanu SMS", last: null };
let queue = [];
function askStatus(id) {
  return new Promise((resolve) => {
    queue.push({ id, resolve });
    if (queue.length > 1) return;
    setTimeout(() => {
      const waiting = queue.splice(0);
      const ids = [...new Set(waiting.map((item) => item.id))];
      for (let from = 0; from < ids.length; from += BATCH) {
        const part = new Set(ids.slice(from, from + BATCH));
        const answer = (data) => waiting.filter((item) => part.has(item.id)).forEach((item) => item.resolve(data?.[item.id] || UNKNOWN));
        ehealthHelper.patientSmsStatus([...part]).then((res) => answer(res?.data)).catch(() => answer(null));
      }
    }, 30);
  });
}

const dateTime = (value) =>
  new Date(value).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

function StatusLine({ last, cancelNotice = false, emptyLabel = "" }) {
  const { production } = useEhealthRuntime();
  if (!last) return emptyLabel ? <span className="block text-[11px] font-normal text-slate-500">{emptyLabel}</span> : null;
  const failed = last.status === "error" || last.status === "bounced";
  const state = { sending: "w trakcie wysyłki", sent: "wysłany", delivered: "doręczony", bounced: "niedoręczony", error: "niewysłany" }[last.status] || last.status;
  const tone = failed ? "text-rose-700 font-semibold" : last.status === "sending" ? "text-slate-500" : "text-emerald-700 font-semibold";
  return (
    <span className={`block text-[11px] ${tone}`}>
      {last.simulated && !production ? "TEST · " : ""}{cancelNotice ? "Informacja o anulowaniu" : "SMS"} {cancelNotice ? { sent: "wysłana", delivered: "doręczona", bounced: "niedoręczona", error: "niewysłana", sending: "w trakcie wysyłki" }[last.status] || state : state} {dateTime(last.at)}{last.recipientMasked ? ` na ${last.recipientMasked}` : ""}
      {last.by ? ` · ${last.by}` : ""}
      {failed && last.error ? ` · ${last.error}` : ""}
      {failed ? " – spróbuj ponownie." : ""}
    </span>
  );
}

function SendWindow({ documentId, onClose }) {
  const { production } = useEhealthRuntime();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let alive = true;
    ehealthHelper
      .patientSmsPreview(documentId)
      .then((res) => alive && setData(res?.data || null))
      .catch((err) => alive && setError(unwrapEhealthError(err).message));
    return () => { alive = false; };
  }, [documentId]);

  const send = async () => {
    setSending(true);
    setError("");
    try {
      const res = await ehealthHelper.sendPatientSms(documentId);
      toast.success(res.data.simulated ? "Symulacja – nic nie wysłano." : `SMS wysłany na ${res.data.recipientMasked}`);
      window.dispatchEvent(new Event(CHANGED));
      onClose();
    } catch (err) {
      setError(unwrapEhealthError(err).message);
      window.dispatchEvent(new Event(CHANGED));
      setSending(false);
    }
  };

  const problem = error || data?.reason || "";
  return createPortal(
    <div className="fixed inset-0 z-[250] flex items-center justify-center bg-slate-900/60 p-3" onClick={(e) => e.stopPropagation()}>
      <div className="flex w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white text-left shadow-2xl" role="dialog" aria-label="Wyślij SMS do pacjenta">
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
          <h3 className="mr-auto text-sm font-bold text-slate-900">Wyślij SMS do pacjenta</h3>
          {data?.simulated && !production && <span className="rounded-full border border-amber-400 bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">TEST</span>}
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Zamknij"><X size={18} /></button>
        </div>
        <div className="space-y-2 p-4 text-xs text-slate-700">
          {!data && !error && <p>Przygotowuję podgląd…</p>}
          {data && (
            <>
              <p><span className="font-semibold">Numer pacjenta:</span> <span className="font-mono">{data.recipient || "—"}</span></p>
              <p className="text-[11px] text-slate-500">{data.family
                ? "Numer wpisany dla członka rodziny – zmienisz go w oknie „Wpisz dane”."
                : "Numer z kartoteki pacjenta – zmienisz go przez „Popraw dane” (zapis w karcie pacjenta) albo w kartotece."}</p>
              {data.simulated && !production && (
                <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-amber-900">Symulacja: nic nie zostanie wysłane.</p>
              )}
              {data.text && (
                <>
                  <p className="font-semibold">Treść (nadawca {data.sender || "CM7"}, {data.length}/160 znaków):</p>
                  <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[13px] leading-relaxed text-slate-900">{data.text}</p>
                </>
              )}
            </>
          )}
          {problem && <p className="rounded-lg border border-rose-200 bg-rose-50 p-2 font-semibold text-rose-800">{problem}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 px-4 py-3">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700">Zamknij</button>
          <button type="button" onClick={send} disabled={sending || !data?.available} className="rounded-xl bg-[#0D5C46] px-4 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">
            {sending ? "Wysyłam…" : "Wyślij"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * „Wyślij SMS” with the last status of the document's message. The server sends through the SMS gateway; nothing
 * opens on the doctor's own phone. `statusOnly` shows just the status, `hideStatus` just the button.
 */
export default function PatientSms({ documentId, className = "", iconSize = 14, statusOnly = false, hideStatus = false, showReason = false, refreshKey = "", block = false, inline = false, cancelNotice = false, emptyLabel = "" }) {
  const [state, setState] = useState(null);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [askedAt, setAskedAt] = useState(() => Date.now());

  const load = useCallback(() => {
    if (!documentId) return;
    askStatus(String(documentId)).then((answer) => { setAskedAt(Date.now()); setState(answer); });
  }, [documentId]);

  useEffect(() => {
    load();
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, [load, refreshKey]);

  // The same pause everywhere (the server's): the button comes back by itself when it is over.
  useEffect(() => {
    if (state?.reason !== "Wiadomość została już wysłana") return undefined;
    const wait = state.retryAfterSec ? state.retryAfterSec * 1000 + 500 : RESEND_MS;
    const timer = setTimeout(load, wait);
    return () => clearTimeout(timer);
  }, [state, load]);

  // While the pause runs the time left counts down.
  useEffect(() => {
    if (state?.reason !== "Wiadomość została już wysłana") return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state]);

  if (!documentId) return null;
  if (statusOnly) return <StatusLine last={state?.last} cancelNotice={cancelNotice} emptyLabel={emptyLabel} />;
  const paused = state?.reason === "Wiadomość została już wysłana";
  const wait = Math.max(1, Math.ceil((state?.retryAfterSec || 60) - Math.max(0, now - askedAt) / 1000));
  const pauseText = paused ? `Ponowna wysyłka możliwa za ${wait < 60 ? `${wait} s` : `${Math.ceil(wait / 60)} min`}` : "";
  const reason = state ? (paused ? pauseText : state.reason) : "Sprawdzam…";
  return (
    <span className={inline ? "flex flex-wrap items-center gap-2" : `${block ? "flex w-full" : "inline-flex"} flex-col items-stretch gap-1`}>
      <span title={reason} className={inline ? "inline-flex" : "inline-flex flex-col"}>
        <button type="button" disabled={!state?.available} onClick={(e) => { e.stopPropagation(); setOpen(true); }} className={`${className} whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40`}>
          <Smartphone size={iconSize} /> {cancelNotice ? (state?.last ? "Wyślij SMS o anulowaniu ponownie" : "Wyślij SMS o anulowaniu") : state?.last ? "Wyślij SMS ponownie" : "Wyślij SMS"}
        </button>
      </span>
      {(showReason || paused || /numeru telefonu/.test(state?.reason || "")) && state && !state.available && <span className={`text-[11px] ${/numeru telefonu/.test(state.reason || "") ? "font-semibold text-rose-700" : "font-normal text-amber-800"}`}>{paused ? pauseText : state.reason}</span>}
      {!hideStatus && <StatusLine last={state?.last} cancelNotice={cancelNotice} emptyLabel={emptyLabel} />}
      {open && <SendWindow documentId={documentId} onClose={() => { setOpen(false); load(); }} />}
    </span>
  );
}
