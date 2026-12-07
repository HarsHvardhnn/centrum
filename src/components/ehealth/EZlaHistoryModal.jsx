import React, { useMemo, useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import ehealthHelper, { unwrapEhealthError } from "../../helpers/ehealthHelper";
import { formatDateTime, formatPeriod } from "./ezlaFormat";
import { icdRoot } from "./visitIcd";
import { isCancelledLeave, polishDay } from "./ezlaRules";
import { canCancel, canPrint, statusLabel } from "./ehealthStatus";

const isCm7Facility = (name) => /centrum medyczne 7|\bcm7\b/i.test(String(name || ""));

/** One card per certificate: CM7Med's own documents joined with ZUS's list for this patient. */
export function buildLeaveCards(clinic, zus, ownPwz = "") {
  const cards = [];
  // A certificate in ZUS written under the licence number of a doctor who works here is ours, whatever the facility line says.
  const ownLicences = new Set([ownPwz, ...(clinic || []).map((row) => row.payload?.pwz)].map((v) => String(v || "").trim()).filter(Boolean));
  const bySeries = new Map();
  for (const row of clinic || []) {
    // Attempts that never reached ZUS are not sick leaves.
    if (!["submitted", "issued", "cancelled"].includes(row.status) || row.payload?.sandboxOnly) continue;
    const payload = row.payload || {};
    const refs = payload.refs || {};
    const card = {
      origin: "cm7",
      document: { ...row, service: "ezla" },
      series: refs.ezlaSeries || "",
      number: refs.ezlaNumber || "",
      from: String(payload.from || "").slice(0, 10),
      to: String(payload.to || "").slice(0, 10),
      issuedAt: formatDateTime(row.createdAt),
      cancelled: row.status === "cancelled",
      status: statusLabel({ ...row, service: "ezla" }),
      icd: icdRoot(payload.icd10 || payload.diseaseStatisticalNumber || ""),
      doctorName: payload.doctorName || "",
      pwz: payload.pwz || "",
      facility: payload.issuingPlace?.name || "Centrum Medyczne 7",
      payerId: (payload.payers || []).map((p) => p.name || p.identifier || p.id).filter(Boolean).join(", "),
      kind: payload.familyMemberCode ? `Opieka (Z-15)${payload.relationship ? ` – ${payload.relationship}` : ""}` : "Własna choroba",
      suggestion: payload.suggestion === "1" ? "1 – chory powinien leżeć" : payload.suggestion === "2" ? "2 – chory może chodzić" : "",
      letters: [payload.disease1, payload.disease2, payload.disease3, payload.disease4].filter(Boolean).join(", "),
      hospital: payload.hospitalFrom && payload.hospitalTo ? formatPeriod(payload.hospitalFrom, payload.hospitalTo) : "",
      cancelInfo: row.status === "cancelled"
        ? [formatDateTime(payload.cancelledAt), payload.cancelledByName, payload.cancellationReason && `powód: ${[payload.cancellationCode, payload.cancellationReason].filter(Boolean).join(" – ")}`].filter(Boolean).join(" · ")
        : "",
    };
    cards.push(card);
    if (card.series && card.number) bySeries.set(`${card.series}${card.number}`, card);
  }
  for (const row of zus || []) {
    const existing = row.series && row.number ? bySeries.get(`${row.series}${row.number}`) : null;
    if (existing) {
      existing.zusStatus = row.status || "";
      if (isCancelledLeave(row.status)) {
        existing.cancelled = true;
        existing.status = "Anulowane";
      }
      existing.hospital = existing.hospital || (row.hospitalDays && row.hospitalDays !== "0" ? `${row.hospitalDays} dni` : "");
      continue;
    }
    cards.push({
      origin: isCm7Facility(row.facility) || ownLicences.has(String(row.pwz || "").trim()) ? "cm7" : "other",
      document: null,
      series: row.series || "",
      number: row.number || "",
      from: row.from || "",
      to: row.to || "",
      issuedAt: polishDay(row.issuedAt),
      cancelled: isCancelledLeave(row.status),
      status: row.status || "",
      icd: icdRoot(row.icd),
      doctorName: row.doctorName || "",
      pwz: row.pwz || "",
      facility: row.facility || "",
      payerId: String(row.payerId || "").trim(),
      kind: "",
      suggestion: "",
      letters: "",
      hospital: row.hospitalDays && row.hospitalDays !== "0" ? `${row.hospitalDays} dni` : "",
      cancelInfo: "",
    });
  }
  return cards
    .map((card, index) => ({ ...card, key: `${card.series}${card.number}-${card.from}-${index}` }))
    .sort((a, b) => String(b.from).localeCompare(String(a.from)));
}

/** Numbers of the other active certificates that share a day with this one. */
function overlapsOf(card, cards) {
  if (card.cancelled || !card.from || !card.to) return [];
  return cards
    .filter((o) => o !== card && !o.cancelled && o.from && o.to && o.from <= card.to && o.to >= card.from)
    .map((o) => [o.series, o.number].filter(Boolean).join(" ") || "bez numeru");
}

const FILTERS = [
  ["all", "Wszystkie", () => true],
  ["active", "Aktywne", (c) => !c.cancelled],
  ["cancelled", "Anulowane", (c) => c.cancelled],
];

export default function EZlaHistoryModal({ patientName, pesel, clinic, zus, error, busy, onClose, onDuplicate, onCancel }) {
  const [filter, setFilter] = useState("all");
  const [origin, setOrigin] = useState("all");
  const cards = useMemo(() => buildLeaveCards(clinic, zus), [clinic, zus]);
  const byOrigin = cards.filter((c) => origin === "all" || c.origin === origin);
  const visible = byOrigin.filter(FILTERS.find(([id]) => id === filter)[2]);
  const act = (promise) => promise.catch((err) => toast.error(unwrapEhealthError(err).message, { id: "ezla-history" }));
  const chip = (on) => `rounded-lg border px-3 py-1 text-xs font-semibold ${on ? "border-indigo-700 bg-indigo-700 text-white" : "border-slate-200 bg-white text-slate-600"}`;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/40 p-4">
      <div className="flex max-h-[86dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <h4 className="font-bold">Historia zwolnień e-ZLA</h4>
            <p className="text-xs text-slate-500">{patientName} · PESEL {pesel || "—"}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Zamknij"><X size={16} /></button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 border-b bg-slate-50 px-4 py-2">
          {FILTERS.map(([id, label, test]) => (
            <button key={id} type="button" onClick={() => setFilter(id)} className={chip(filter === id)}>{label} ({busy ? "…" : byOrigin.filter(test).length})</button>
          ))}
          <select value={origin} onChange={(e) => setOrigin(e.target.value)} className="ml-auto rounded-lg border border-slate-300 px-2 py-1 text-xs">
            <option value="all">Wszystkie placówki</option>
            <option value="cm7">Wystawione w CM7</option>
            <option value="other">Inne placówki</option>
          </select>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {busy && <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={14} className="animate-spin" /> Pobieranie z CM7 i z ZUS…</p>}
          {error && <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">{error}</p>}
          {!busy && !visible.length && <p className="text-sm text-slate-500">Brak zwolnień w wybranej kategorii.</p>}
          {visible.map((card) => {
            const clash = overlapsOf(card, cards);
            const doc = card.document;
            return (
              <article key={card.key} className={`rounded-xl border p-3 ${clash.length ? "border-amber-400 bg-amber-50/50" : "border-slate-200 bg-white"}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">Niezdolność do pracy {formatPeriod(card.from, card.to) || "—"}{card.icd ? ` · ICD-10 ${card.icd}` : ""}</p>
                    <p className="mt-1 text-xs text-slate-600">
                      {[card.series, card.number].filter(Boolean).join(" ") || "bez serii i numeru"}{card.issuedAt ? ` · wystawiono ${card.issuedAt}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${card.cancelled ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800"}`}>{card.cancelled ? "Anulowane" : "Aktywne"}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${card.origin === "cm7" ? "bg-slate-800 text-white" : "bg-sky-100 text-sky-800"}`}>{card.origin === "cm7" ? "CM7" : "Inna placówka"}</span>
                  </div>
                </div>
                {clash.length > 0 && <p className="mt-1 text-xs font-semibold text-amber-800">Okres nakłada się z aktywnym: {clash.join(", ")}</p>}
                <div className="mt-2 space-y-0.5 text-xs text-slate-700">
                  {card.kind && <p>Rodzaj: {card.kind}</p>}
                  {card.suggestion && <p>Wskazanie: {card.suggestion}</p>}
                  {card.letters && <p>Kody literowe: {card.letters}</p>}
                  {card.hospital && <p>Pobyt w szpitalu: {card.hospital}</p>}
                  <p>Wystawił: {card.doctorName || "—"}{card.pwz ? ` · PWZ ${card.pwz}` : ""}{card.facility ? ` · ${card.facility}` : ""}</p>
                  {card.payerId && <p>Płatnik: {card.payerId}</p>}
                  {card.cancelInfo && <p className="text-rose-700">Anulowano: {card.cancelInfo}</p>}
                </div>
                {doc && (
                  <div className="mt-2 flex flex-wrap gap-3 text-xs font-semibold">
                    {canPrint(doc) && <button type="button" onClick={() => act(ehealthHelper.previewDocument("ezla", doc.id))} className="text-indigo-700">Podgląd PDF</button>}
                    {canPrint(doc) && !card.cancelled && <button type="button" onClick={() => act(ehealthHelper.printDocument("ezla", doc.id))} className="text-indigo-700">Drukuj</button>}
                    {canCancel(doc) && !card.cancelled && <button type="button" onClick={() => onCancel({ ...doc, patientName })} className="text-rose-700">Anuluj</button>}
                    <button type="button" onClick={() => onDuplicate(doc, card.cancelled)} className="text-indigo-700">Powiel</button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
