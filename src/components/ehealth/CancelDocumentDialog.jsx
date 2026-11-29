import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import P1SignDialog from "./P1SignDialog";
import ehealthHelper, { unwrapEhealthError } from "../../helpers/ehealthHelper";
import { accessCodeOf } from "./ehealthStatus";
import { formatPeriod } from "./ezlaFormat";

const NAMES = { ezla: "e-ZLA", prescription: "e-recepty", referral: "e-skierowania" };

/**
 * The one cancel window of the e-health documents: used on the visit card, in the issuing screens and in the
 * history. It names the document, asks for the reason (for e-ZLA from the ZUS dictionary) and for the doctor's
 * certificate password.
 */
export default function CancelDocumentDialog({ document: doc, patientName, onClose, onCancelled }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [reasons, setReasons] = useState([]);
  const service = doc?.service;
  const ezla = service === "ezla";

  useEffect(() => {
    setReason("");
    setNote("");
    if (!ezla) return;
    ehealthHelper.ezlaCancelReasons()
      .then((res) => setReasons(res?.data || []))
      .catch((err) => toast.error(unwrapEhealthError(err).message));
  }, [doc?.id]);

  if (!doc) return null;
  const payload = doc.payload || {};
  const refs = payload.refs || {};
  const patient = patientName || doc.patientName || [payload.patientForDocument?.given, payload.patientForDocument?.family].filter(Boolean).join(" ");
  const number = ezla ? [refs.ezlaSeries, refs.ezlaNumber].filter(Boolean).join(" ") : refs.documentNumber || "";
  const details = [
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
          toast.success(ezla ? "e-ZLA anulowane w ZUS." : "Dokument anulowany w P1.");
          onCancelled?.(res?.data || { ...doc, status: "cancelled" });
          onClose?.();
        } catch (err) {
          const { message, eventId } = unwrapEhealthError(err);
          throw new Error(`Nie udało się anulować ${NAMES[service] || "dokumentu"}. ${message}${eventId ? ` Numer zdarzenia: ${eventId}` : ""}`);
        }
      }}
    >
      <div className="space-y-3 text-xs">
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
          <strong>Tej operacji nie można cofnąć.</strong> Dokument zostanie wycofany z {ezla ? "ZUS" : "P1"}.
        </p>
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
                {reasons.map((r) => <option key={r.code} value={r.code}>{r.code} – {r.title}</option>)}
              </select>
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
