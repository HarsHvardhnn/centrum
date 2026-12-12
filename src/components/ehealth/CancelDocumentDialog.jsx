import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import P1SignDialog from "./P1SignDialog";
import PatientSms from "./PatientSms";
import EZlaIssuedView, { otherParts } from "./EZlaIssuedView";
import ehealthHelper, { unwrapEhealthError } from "../../helpers/ehealthHelper";
import { accessCodeOf } from "./ehealthStatus";
import { formatDateTime, formatPeriod } from "./ezlaFormat";

// ZUS gives no explanation on screen; the wording follows its dictionary.
const REASON_HINTS = {
  B: "B – błąd systemu: zwolnienie jest błędne z powodu błędu systemu.",
};
// E and X belong to paper forms entered into the system later: ZUS refuses them for an e-ZLA (its error W005).
const PAPER_ONLY = ["E", "X"];
const dayCount = (from, to) => (from && to ? Math.round((Date.parse(`${String(to).slice(0, 10)}T12:00:00Z`) - Date.parse(`${String(from).slice(0, 10)}T12:00:00Z`)) / 86400000) + 1 : 0);

const NAMES = { ezla: "e-ZLA", prescription: "e-recepty", referral: "e-skierowania" };
const CANCELLED_TITLE = {
  ezla: "Zwolnienie zostało anulowane w ZUS",
  prescription: "E-recepta została anulowana",
  referral: "E-skierowanie zostało anulowane",
};

/**
 * The one cancel window of the e-health documents: used on the visit card, in the issuing screens and in the
 * history. It names the document, asks for the reason (for e-ZLA from the ZUS dictionary) and for the doctor's
 * certificate password.
 */
export default function CancelDocumentDialog({ document: doc, patientName, onClose, onCancelled, keepsResult }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [reasons, setReasons] = useState([]);
  // A cancelled document is confirmed on its own screen, wherever the cancellation was started.
  const [done, setDone] = useState(null);
  const service = doc?.service;
  const ezla = service === "ezla";

  useEffect(() => {
    setReason("");
    setNote("");
    if (!ezla) return;
    ehealthHelper.ezlaCancelReasons()
      .then((res) => setReasons([...(res?.data || [])].sort((a, b) => String(a.code).localeCompare(String(b.code)))))
      .catch((err) => toast.error(unwrapEhealthError(err).message));
  }, [doc?.id]);

  // A cancelled sick note has one result screen, the same wherever the cancellation was started.
  if (done && done.service === "ezla") {
    const p = done.payload || {};
    const failed = (err) => toast.error(unwrapEhealthError(err).message || err.message, { id: "ezla-cancelled" });
    return (
      <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/60 p-4">
        <div role="dialog" aria-label="Zaświadczenie anulowane" className="max-h-[92dvh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
          <EZlaIssuedView
            result={done}
            days={dayCount(p.from, p.to)}
            onPreview={() => ehealthHelper.previewDocument("ezla", done.id).catch(failed)}
            onPrint={() => ehealthHelper.printDocument("ezla", done.id).catch(failed)}
            onClose={() => { setDone(null); onClose?.(); }}
          />
        </div>
      </div>
    );
  }
  if (done) {
    const p = done.payload || {};
    const kind = done.service || service || "referral";
    const number = accessCodeOf(done);
    return (
      <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/60 p-4">
        <div role="dialog" aria-label="Dokument anulowany" className="w-full max-w-md space-y-3 rounded-2xl border-4 border-rose-600 bg-white p-5 text-center text-sm shadow-2xl">
          <p className="font-bold text-rose-800">{CANCELLED_TITLE[kind]}</p>
          {number && (
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-500">Kod dostępu</p>
              <p className="font-mono text-3xl font-black text-rose-700 line-through">{number}</p>
            </div>
          )}
          {p.refs?.documentNumber && <p className="font-mono text-xs text-slate-500 line-through">{p.refs.documentNumber}</p>}
          <p className="text-xs text-slate-600">
            Anulowano {formatDateTime(p.cancelledAt || done.updatedAt)}{p.cancelledByName ? ` · ${p.cancelledByName}` : ""}
            {p.cancellationReason ? ` · powód: ${[p.cancellationCode, p.cancellationReason].filter(Boolean).join(" – ")}` : ""}
          </p>
          {(kind === "prescription" || kind === "referral") && done.id && <PatientSms documentId={done.id} refreshKey="cancelled" cancelNotice emptyLabel="Informacja o anulowaniu: nie wysyłano" className="mx-auto inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700" />}
          <button type="button" onClick={() => { setDone(null); onClose?.(); }} className="rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white">Zamknij</button>
        </div>
      </div>
    );
  }
  if (!doc) return null;
  const payload = doc.payload || {};
  const refs = payload.refs || {};
  const patient = patientName || doc.patientName || [payload.patientForDocument?.given, payload.patientForDocument?.family].filter(Boolean).join(" ");
  const number = ezla ? [refs.ezlaSeries, refs.ezlaNumber].filter(Boolean).join(" ") : refs.documentNumber || "";
  const drugNames = (Array.isArray(payload.items) ? payload.items : []).map((item) => item.drug?.name || (item.recipeText ? "Receptura" : "")).filter(Boolean).join(", ");
  const rxKind = payload.items?.[0]?.category || payload.items?.[0]?.kind || "";
  const details = [
    service === "prescription" && ["Lek", drugNames],
    service === "prescription" && rxKind && ["Rodzaj", rxKind],
    service === "prescription" && doc.createdAt && ["Data wystawienia", formatDateTime(doc.createdAt)],
    ["Pacjent", patient],
    ezla && ["Okres", formatPeriod(payload.from, payload.to)],
    ["Rozpoznanie ICD-10", payload.icd10 || payload.icd10Code || payload.items?.[0]?.icd10Code],
    !ezla && ["Kod dostępu", accessCodeOf(doc)],
    !ezla && number && ["Numer dokumentu", number],
  ].filter((row) => row && row[1]);

  return (
    <P1SignDialog
      open
      isDestructive
      layer="z-[120]"
      doctorLine={ezla ? "Anulowanie w ZUS" : "Anulowanie w P1"}
      title={ezla ? `Anulowanie e-ZLA ${number}` : `Anulowanie ${NAMES[service] || "dokumentu"}`}
      actionText={ezla ? "Podpisz i anuluj w ZUS" : "Podpisz i anuluj w P1"}
      offlineText="Brak połączenia – dokument nie został anulowany. Spróbuj ponownie."
      onClose={onClose}
      onConfirm={async () => {
        if (ezla && !reason) throw new Error("Wybierz powód anulowania z listy.");
        if (service === "prescription" && reason.trim().length < 5) throw new Error("Powód anulowania musi mieć co najmniej 5 znaków.");
        if (service === "referral" && reason.trim().length < 5) throw new Error("Powód anulowania musi mieć co najmniej 5 znaków.");
        try {
          const res = await ehealthHelper.cancelDocument(service, doc.id, reason.trim(), ezla ? { note: note.trim() } : {});
          const cancelled = { ...doc, ...(res?.data || {}), service, status: "cancelled" };
          // The window that issued the document shows the result itself, and the result window says everything:
          // never a second message (toast or popup) on top of it.
          if (keepsResult?.(cancelled)) {
            onCancelled?.(cancelled);
            onClose?.();
            return;
          }
          setDone(cancelled);
          onCancelled?.(cancelled);
        } catch (err) {
          const { message, eventId } = unwrapEhealthError(err);
          throw new Error(`Nie udało się anulować ${NAMES[service] || "dokumentu"}. ${message}${eventId ? ` Numer zdarzenia: ${eventId}` : ""}`);
        }
      }}
    >
      <div className="space-y-3 text-xs">
        <p className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-rose-900">
          <strong>Tej operacji nie można cofnąć.</strong> Dokument zostanie wycofany z {ezla ? "ZUS" : "P1"}.
        </p>
        {ezla && otherParts(payload.split, refs).map((part) => (
          <p key={part.number} role="status" className="rounded-xl border border-sky-300 bg-sky-50 p-3 text-sky-900">
            Anulujesz tylko {number} ({formatPeriod(payload.from, payload.to)}). Zwolnienie ma też drugie zaświadczenie: <strong>{part.series} {part.number} ({formatPeriod(part.from, part.to)})</strong> – jeśli i ono jest błędne, anuluj je osobno.
          </p>
        ))}
        <dl className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          {details.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3 py-0.5">
              <dt className="text-slate-500">{label}</dt>
              <dd className="text-right font-semibold text-slate-800">{value}</dd>
            </div>
          ))}
        </dl>
        {ezla ? (
          <>
            <label className="block font-bold text-slate-700">Powód anulowania *
              <select value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-2.5 font-normal">
                <option value="">Wybierz z listy ZUS</option>
                {reasons.map((r) => <option key={r.code} value={r.code} disabled={PAPER_ONLY.includes(r.code)}>{r.code} – {r.title}{PAPER_ONLY.includes(r.code) ? " (tylko dla druków papierowych)" : ""}</option>)}
              </select>
              {REASON_HINTS[reason] && <span className="mt-1 block font-normal text-slate-500">{REASON_HINTS[reason]}</span>}
            </label>
            <label className="block font-bold text-slate-700">Notatka wewnętrzna (nie jest wysyłana do ZUS)
              <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 p-2.5 font-normal" />
            </label>
          </>
        ) : (
          <label className="block font-bold text-slate-700">Powód anulowania *
            <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="co najmniej 5 znaków" className="mt-1 w-full rounded-xl border border-slate-200 p-2.5 font-normal" />
          </label>
        )}
      </div>
    </P1SignDialog>
  );
}
