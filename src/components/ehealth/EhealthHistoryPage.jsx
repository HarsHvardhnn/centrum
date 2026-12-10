import PatientSms from "./PatientSms";
import EventNumber from "./EventNumber";
import React, { useEffect, useRef, useState } from "react";
import { useSearchParams, useNavigate, Link } from "react-router-dom";
import useEhealthRuntime from "../../hooks/useEhealthRuntime";
import { DocumentPreviewModal, DocumentDetailsModal } from "./EhealthDocumentModals";
import { DocumentAccessModal, AuditLogModal } from "./EhealthShareAndAuditModals";
import { useUser } from "../../context/userContext";
import useEhealthAccess from "../../hooks/useEhealthAccess";
import clinicFlowHelper from "../../helpers/clinicFlowHelper";
import appointmentHelper from "../../helpers/appointmentHelper";
import { toast } from "sonner";
import ehealthHelper, { unwrapEhealthError, PRINTED_EVENT } from "../../helpers/ehealthHelper";
import CancelDocumentDialog from "./CancelDocumentDialog";
import { formatDateTime, formatPeriod } from "./ezlaFormat";
import {
  SERVICE_LABELS,
  statusLabel,
  statusClass,
  canRetry,
  canCancel,
  canPrint,
  accessCodeOf,
  isAttempt,
} from "./ehealthStatus";

/** A sent sick note whose employer will not receive it electronically: it has to be printed, signed and handed over. */
function needsEmployerPrint(row) {
  const payload = row.payload || {};
  return row.service === "ezla" && ["submitted", "issued"].includes(row.status) && !payload.sandboxOnly
    && (payload.payers || []).length > 0 && (payload.doNotSend || payload.payers.some((p) => p.hasPue === false));
}

const btn = "block w-full rounded border border-gray-300 px-2 py-1 text-center text-xs text-gray-800 hover:bg-gray-50 disabled:opacity-50";
/** A fixed place in the button row (empty when the button does not apply). */
const Slot = ({ children, wide }) => <div className={wide ? "min-w-[96px] shrink-0" : "w-[96px] shrink-0"}>{children}</div>;

const EMPTY_FILTERS = {
  patient: "", service: "", status: "", visitFrom: "", visitTo: "", visitType: "", visitCategory: "", visitDoctorId: "",
  from: "", to: "", drug: "", icd10: "", pin: "", documentNumber: "", text: "", mine: false,
};

/** ICD-10 filter with suggestions from the dictionary, as in the issuing forms. */
function IcdFilter({ label, field, value, onChange }) {
  // What is typed only drives the suggestions; the list below is filtered by a chosen code (or Enter), not by every letter.
  const [text, setText] = useState(value || "");
  useEffect(() => { setText(value || ""); }, [value]);
  const [hits, setHits] = useState([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const latest = useRef(0);
  useEffect(() => {
    const q = String(text || "").trim();
    if (!open || q.length < 2) {
      setHits([]);
      setBusy(false);
      return undefined;
    }
    const mine = ++latest.current;
    setBusy(true);
    const timer = setTimeout(() => {
      appointmentHelper.searchIcd10(q)
        .then((rows) => { if (latest.current === mine) setHits(Array.isArray(rows) ? rows.slice(0, 10) : []); })
        .catch(() => { if (latest.current === mine) setHits([]); })
        .finally(() => { if (latest.current === mine) setBusy(false); });
    }, 300);
    return () => clearTimeout(timer);
  }, [text, open]);
  return (
    <div className="relative">
      <span className={label}>Rozpoznanie ICD-10 dokumentu</span>
      <input value={text} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setText(e.target.value); if (!e.target.value.trim()) onChange(""); }}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onChange(text.trim()); setOpen(false); } }}
        placeholder="kod lub nazwa – wybierz z listy albo Enter" maxLength={80} className={`${field} w-full`} />
      {open && String(text || "").trim().length >= 2 && (
        <div className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border bg-white text-sm shadow-lg">
          {busy ? <p className="px-3 py-2 text-gray-500">Szukam…</p> : hits.length === 0 ? <p className="px-3 py-2 text-gray-500">Brak wyników</p> : hits.map((row) => (
            <button key={row.code} type="button" onMouseDown={(e) => { e.preventDefault(); setText(row.code); onChange(row.code); setOpen(false); }} className="block w-full px-3 py-1.5 text-left hover:bg-teal-50">
              <span className="mr-2 font-mono font-bold text-teal-800">{row.code}</span>{row.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const EhealthHistoryPage = () => {
  const [searchParams] = useSearchParams();
  const { user } = useUser();
  const isAdmin = user?.role === "admin";
  const isReception = user?.role === "receptionist";
  const access = useEhealthAccess();
  // someone who only received shared documents (no service of their own) has the same short filter set as reception
  const sharedOnly = user?.role === "doctor" && access.loaded && !access.hasAny;
  // doctors and the administrator see the clinical filters; reception and shared-only users only what they need to find and print a document
  const clinical = !isReception && !sharedOnly;
  const PAGE = 100;
  const [filters, setFilters] = useState({
    ...EMPTY_FILTERS,
    service: searchParams.get("service") || "",
  });
  const visitId = searchParams.get("visitId") || "";
  const patientId = searchParams.get("patientId") || "";
  const navigate = useNavigate();
  const { production, runtime } = useEhealthRuntime();
  const [previewDoc, setPreviewDoc] = useState(null);
  const [detailsDoc, setDetailsDoc] = useState(null);
  const [accessDoc, setAccessDoc] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [printOnly, setPrintOnly] = useState(false);
  const [showAttempts, setShowAttempts] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [doctors, setDoctors] = useState([]);
  const [drugHits, setDrugHits] = useState([]);
  const [total, setTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [categories, setCategories] = useState([]);
  const [denied, setDenied] = useState("");
  const reversedRange = Boolean(filters.from && filters.to && filters.from > filters.to);
  const requestRef = useRef(0);
  const abortRef = useRef(null);
  const rowsRef = useRef([]);

  rowsRef.current = rows;
  // A document printed from this list (or from a window opened over it) shows "Wydrukowano" at once.
  useEffect(() => {
    const onPrinted = (event) => {
      const { id, at } = event.detail || {};
      setRows((prev) => prev.map((row) => (String(row.id) === String(id) ? { ...row, printedAt: row.printedAt || at, lastPrintedAt: at } : row)));
    };
    window.addEventListener(PRINTED_EVENT, onPrinted);
    return () => window.removeEventListener(PRINTED_EVENT, onPrinted);
  }, []);
  const patch = (partial) => setFilters((prev) => ({ ...prev, ...partial }));

  const load = async (current = filters, append = false) => {
    if (current.from && current.to && current.from > current.to) { setRows([]); setTotal(0); return; }
    const requestId = ++requestRef.current;
    // The previous list request is of no use any more: cancel it instead of waiting for it.
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      if (append) setLoadingMore(true); else setLoading(true);
      const res = await ehealthHelper.history({
        ...current,
        visitId: visitId || undefined,
        patientId: patientId || undefined,
        mine: current.mine ? "1" : undefined,
        slim: "1",
        limit: PAGE,
        offset: append ? rowsRef.current.length : 0,
      }, controller.signal);
      if (requestId !== requestRef.current) return;
      if (!res?.success) throw new Error(res?.error?.message || "Błąd historii");
      setRows((prev) => (append ? [...prev, ...(res.data || [])] : res.data || []));
      setTotal(res.total ?? (res.data || []).length);
    } catch (err) {
      if (requestId === requestRef.current) {
        // no e-Health access and nothing shared: the server says so (403) and the page says it too, instead of an empty search form
        if (err?.response?.status === 403) setDenied(unwrapEhealthError(err).message || "Brak dostępu do e-Zdrowia.");
        else toast.error(unwrapEhealthError(err).message);
      }
    } finally {
      if (requestId === requestRef.current) { setLoading(false); setLoadingMore(false); }
    }
  };

  // Live filtering: results follow the fields, no "Filtruj" button.
  useEffect(() => {
    const timer = setTimeout(() => load(filters), 300);
    return () => clearTimeout(timer);
  }, [filters]);

  useEffect(() => {
    if (!isAdmin) return;
    clinicFlowHelper.doctors().then((list) => setDoctors(Array.isArray(list) ? list : [])).catch(() => setDoctors([]));
  }, [isAdmin]);

  useEffect(() => {
    appointmentHelper.getVisitReasons().then((res) => {
      const data = res?.data ?? res;
      setCategories(Array.isArray(data?.categories) ? data.categories : []);
    }).catch(() => setCategories([]));
  }, []);

  // Drug picker: choose a specific medicine from the drug database.
  useEffect(() => {
    const term = filters.drug.trim();
    if (term.length < 3) {
      setDrugHits([]);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      ehealthHelper.searchDrugs(term).then((res) => {
        if (!cancelled) {
          // one line per product: name, strength, form, pack; identical lines are shown once
          const seen = new Set();
          const lines = [];
          for (const hit of Array.isArray(res?.data) ? res.data : []) {
            const label = [hit.name, [hit.strength, hit.form, hit.package].filter(Boolean).join(", ")].filter(Boolean).join(" – ");
            if (seen.has(label.toLowerCase())) continue;
            seen.add(label.toLowerCase());
            lines.push({ ...hit, label });
          }
          setDrugHits(lines.slice(0, 8));
        }
      }).catch(() => !cancelled && setDrugHits([]));
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [filters.drug]);

  const run = async (id, fn, okMessage) => {
    try {
      setBusyId(id);
      await fn();
      if (okMessage) toast.success(okMessage);
      await load();
    } catch (err) {
      toast.error(unwrapEhealthError(err).message);
    } finally {
      setBusyId("");
    }
  };

  // Check-only attempts are shown on request, or when a status is being searched for.
  // Test attempts are never shown to doctors on production.
  const listed = !production && (showAttempts || filters.status) ? rows : rows.filter((row) => !isAttempt(row));
  // A copy opens on the patient's visit, with the patient, the doctor and today's data from ZUS.
  const openCopy = async (row) => {
    try {
      // the list holds short rows: the content of the document is loaded now (and checked for the role)
      const full = row.summary ? (await ehealthHelper.getDocument(row.service, row.id))?.data : row;
      navigate(`/szczegoly-pacjenta/${row.patientId}?appointmentId=${row.visitId}`, { state: { copy: { service: row.service, payload: full?.payload || null, visitId: String(row.visitId) } } });
    } catch (err) {
      toast.error(unwrapEhealthError(err).message);
    }
  };
  const openCancel = async (row) => {
    try {
      const full = row.summary ? (await ehealthHelper.getDocument(row.service, row.id))?.data : row;
      setCancelling({ ...row, ...full, ownedByMe: row.ownedByMe, patientName: row.patientName });
    } catch (err) {
      toast.error(unwrapEhealthError(err).message);
    }
  };
  const shownRows = printOnly ? listed.filter(needsEmployerPrint) : listed;
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" });
  const monday = (() => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  })();
  const quick = (on) => `rounded-lg border px-3 py-1.5 text-sm font-semibold ${on ? "border-teal-700 bg-teal-700 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"}`;

  const field = "p-2 border rounded-lg text-sm bg-white";
  const label = "block text-[11px] font-semibold text-gray-500 mb-1";

  if (denied) {
    return (
      <div className="container mx-auto p-6">
        <div className="mx-auto mt-10 max-w-xl rounded-lg border border-amber-300 bg-amber-50 p-6 text-center">
          <h1 className="mb-2 text-xl font-bold text-amber-900">Brak dostępu do e-Zdrowia</h1>
          <p className="text-sm text-amber-900">Twoje konto nie ma włączonych usług e-Zdrowie i nikt nie udostępnił Ci dokumentu. Dostęp włącza administrator.</p>
          <button type="button" onClick={() => navigate("/administracja")} className="mt-4 rounded-lg bg-amber-800 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-900">Panel główny</button>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-6">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-teal-700 mb-1">Historia e-Zdrowie</h1>
          <p className="text-sm text-gray-500">
            {user?.role === "receptionist" ? "Wystawione e-ZLA, e-recepty i e-skierowania – do wydruku i ponownego wysłania kodu SMS (tylko odczyt)." : isAdmin ? "Dokumenty P1 wszystkich lekarzy." : "Twoje dokumenty P1 oraz dokumenty udostępnione Ci przez innych lekarzy."}
          </p>
        </div>
        {isAdmin && (
          <button type="button" onClick={() => setAuditOpen(true)} className="rounded-lg border border-teal-700 px-3 py-2 text-sm font-semibold text-teal-700 hover:bg-teal-50">
            Dziennik zdarzeń P1
          </button>
        )}
      </div>

      <div className="bg-white border rounded-lg p-4 mb-4 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-gray-500">Wystawione:</span>
          <button type="button" className={quick(filters.from === today && filters.to === today)} onClick={() => patch({ from: today, to: today })}>Dziś</button>
          <button type="button" className={quick(filters.from === monday && filters.to === today && monday !== today)} onClick={() => patch({ from: monday, to: today })}>Ten tydzień</button>
          <button type="button" className={quick(!filters.from && !filters.to)} onClick={() => patch({ from: "", to: "" })}>Wszystkie</button>
          <label className="ml-2 flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={printOnly} onChange={(e) => { setPrintOnly(e.target.checked); if (e.target.checked) patch({ service: "ezla", status: "" }); }} />
            e-ZLA do wydruku dla pracodawcy{printOnly ? ` (${shownRows.length})` : ""}
          </label>
        </div>
        <input
          value={filters.patient}
          onChange={(e) => patch({ patient: e.target.value })}
          placeholder="Szukaj pacjenta: imię, nazwisko lub PESEL"
          className={`${field} w-full`}
        />

        {!clinical && (
          <div className="max-w-xs">
            <span className={label}>Usługa</span>
            <select value={filters.service} onChange={(e) => patch({ service: e.target.value })} className={`${field} w-full`}>
              <option value="">Wszystkie</option>
              <option value="ezla">e-ZLA</option>
              <option value="prescription">e-Recepta</option>
              <option value="referral">e-Skierowanie</option>
            </select>
          </div>
        )}
        {clinical && <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <span className={label}>Usługa</span>
            <select value={filters.service} onChange={(e) => patch({ service: e.target.value })} className={`${field} w-full`}>
              <option value="">Wszystkie usługi</option>
              <option value="prescription">e-Recepta</option>
              <option value="referral">e-Skierowanie</option>
              <option value="ezla">e-ZLA</option>
              <option value="eligibility">eWUŚ</option>
            </select>
          </div>
          <div>
            <span className={label}>Status</span>
            <select value={filters.status} onChange={(e) => patch({ status: e.target.value })} className={`${field} w-full`}>
              <option value="">Wszystkie statusy</option>
              <option value="action">Do podpisu / do ponowienia</option>
              <option value="failed">Błędy / retry</option>
              <option value="issued">Wystawione</option>
              <option value="cancelled">Anulowane</option>
              <option value="draft">Tylko sprawdzone (nie wysłane)</option>
            </select>
          </div>
          {user?.role === "doctor" && (
            <label className="flex items-end gap-2 pb-2 text-sm text-gray-700">
              <input type="checkbox" checked={filters.mine} onChange={(e) => patch({ mine: e.target.checked })} />
              Tylko wystawione przeze mnie
            </label>
          )}
        </div>}

        {clinical && <div>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500">Wizyta</h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <div><span className={label}>Data wizyty od</span><input type="date" value={filters.visitFrom} onChange={(e) => patch({ visitFrom: e.target.value })} className={`${field} w-full`} /></div>
            <div><span className={label}>Data wizyty do</span><input type="date" value={filters.visitTo} onChange={(e) => patch({ visitTo: e.target.value })} className={`${field} w-full`} /></div>
            <div>
              <span className={label}>Rodzaj wizyty</span>
              <select
                value={filters.visitCategory ? `cat:${filters.visitCategory}` : filters.visitType ? `type:${filters.visitType}` : ""}
                onChange={(e) => {
                  const v = e.target.value;
                  patch({ visitCategory: v.startsWith("cat:") ? v.slice(4) : "", visitType: v.startsWith("type:") ? v.slice(5) : "" });
                }}
                className={`${field} w-full`}
              >
                <option value="">Wszystkie rodzaje</option>
                {categories.map((c) => (
                  <optgroup key={c.id} label={c.label}>
                    <option value={`cat:${c.id}`}>Cała kategoria: {c.label}</option>
                    {(c.types || []).map((t) => <option key={t.id} value={`type:${t.displayName}`}>{t.displayName}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
            {isAdmin && (
              <div>
                <span className={label}>Lekarz prowadzący wizytę</span>
                <select value={filters.visitDoctorId} onChange={(e) => patch({ visitDoctorId: e.target.value })} className={`${field} w-full`}>
                  <option value="">Wszyscy lekarze</option>
                  {doctors.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
                </select>
              </div>
            )}
          </div>
        </div>}

        <div>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500">Dokument</h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <div><span className={label}>Data wystawienia od</span><input type="date" value={filters.from} onChange={(e) => patch({ from: e.target.value })} className={`${field} w-full`} /></div>
            <div><span className={label}>Data wystawienia do</span><input type="date" value={filters.to} onChange={(e) => patch({ to: e.target.value })} className={`${field} w-full`} /></div>
            {clinical && (<>
            <div className="relative">
              <span className={label}>Lek (baza leków)</span>
              <input value={filters.drug} onChange={(e) => patch({ drug: e.target.value })} placeholder="np. Medikinet, pantoprazol" className={`${field} w-full`} />
              {drugHits.length > 0 && (
                <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-lg border bg-white text-sm shadow-lg">
                  {drugHits.map((hit, index) => (
                    <li key={`${hit.ean || hit.name}-${index}`}>
                      <button type="button" onClick={() => { patch({ drug: hit.name }); setDrugHits([]); }} className="block w-full px-3 py-1.5 text-left hover:bg-teal-50">
                        {hit.label}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <IcdFilter label={label} field={field} value={filters.icd10} onChange={(icd10) => patch({ icd10 })} />
            <div><span className={label}>Kod dostępu</span><input value={filters.pin} onChange={(e) => patch({ pin: e.target.value })} className={`${field} w-full`} /></div>
            </>)}
            <div><span className={label}>Numer dokumentu (lub jego końcówka)</span><input value={filters.documentNumber} onChange={(e) => patch({ documentNumber: e.target.value })} className={`${field} w-full`} /></div>
            {clinical && <div className="md:col-span-2"><span className={label}>Szukaj w treści dokumentu</span><input value={filters.text} onChange={(e) => patch({ text: e.target.value })} className={`${field} w-full`} /></div>}
          </div>
        </div>

        {reversedRange && <p className="text-sm font-semibold text-red-700">Data „od” jest późniejsza niż data „do” – zamień je miejscami.</p>}
        <div className="flex items-center justify-end">
          {!production && <label className="mr-3 flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={showAttempts} onChange={(e) => setShowAttempts(e.target.checked)} />
            Pokaż próby testowe ({rows.filter(isAttempt).length})
          </label>}
          <button type="button" onClick={() => { setFilters({ ...EMPTY_FILTERS }); setPrintOnly(false); setShowAttempts(false); }} className="rounded-lg border px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">
            Wyczyść filtry
          </button>
        </div>
      </div>

      {loading && rows.length === 0 ? (
        <div className="flex justify-center py-10">
          <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-teal-500" />
        </div>
      ) : (
        <div className={`bg-white border rounded-lg overflow-x-auto transition-opacity ${loading ? "opacity-50" : ""}`}>
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="text-left p-3">Dokument</th>
                <th className="text-left p-3">Status</th>
                <th className="text-left p-3">Czas</th>
                <th className="text-left p-3">Kod dostępu</th>
                <th className="text-left p-3">Błąd</th>
                <th className="text-left p-3">Akcje</th>
              </tr>
            </thead>
            <tbody>
              {shownRows.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-gray-400">
                    Brak dokumentów dla wybranych filtrów.{" "}
                    <button type="button" className="font-semibold text-teal-700 underline" onClick={() => { setFilters({ ...EMPTY_FILTERS }); setPrintOnly(false); setShowAttempts(false); }}>Wyczyść filtry</button>
                    . Dokumenty wystawiasz z karty wizyty.
                  </td>
                </tr>
              )}
              {shownRows.map((row) => {
                const busy = busyId === row.id;
                return (
                  <tr key={row.id} className="border-t align-top">
                    <td className="p-3">
                      <div className="font-medium">{SERVICE_LABELS[row.service] || row.service}</div>
                      {(row.payload?.refs?.documentNumber || row.externalId)
                        ? <div className="font-mono text-[11px] text-slate-600 break-all" title="Numer dokumentu">{row.payload?.refs?.documentNumber || row.externalId}</div>
                        : <div className="text-[11px] italic text-slate-400" title="P1 nie nadał numeru (dokument nie został przyjęty)">brak numeru P1</div>}
                      {row.patientName ? <div className="text-xs text-gray-700">{row.patientName}{row.patientPesel ? ` · ${row.patientPesel}` : ""}</div> : null}
                      {row.service === "ezla" && row.payload?.from ? (
                        <div className="text-[11px] text-gray-700">
                          {formatPeriod(row.payload.from, row.payload.to)}
                          {row.payload.payers?.[0]?.name ? ` · płatnik: ${row.payload.payers.map((p) => p.name).filter(Boolean).join(", ")}` : ""}
                        </div>
                      ) : null}
                      {needsEmployerPrint(row) ? <div className="text-[11px] font-semibold text-amber-800">Do wydruku dla pracodawcy</div> : null}
                      {row.visitDate ? (
                        <div className="text-[11px] text-gray-500">
                          Wizyta {new Date(row.visitDate).toLocaleDateString("pl-PL")}{row.visitStartTime ? ` ${row.visitStartTime}` : ""}
                          {row.visitType ? ` · ${row.visitType}` : ""}{row.visitDoctorName ? ` · ${row.visitDoctorName}` : ""}
                        </div>
                      ) : null}
                      {!row.ownedByMe && row.doctorName ? (
                        <div className={`text-[11px] ${row.sharedToMe ? "text-amber-700" : "text-gray-500"}`}>
                          {row.sharedToMe ? `Udostępnione Ci przez: ${row.doctorName}` : `Wystawił(a): ${row.doctorName}`}
                        </div>
                      ) : null}
                    </td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusClass(row.status)}`}>
                        {statusLabel(row)}
                      </span>
                    </td>
                    <td className="p-3">
                      <div className="whitespace-nowrap" title="Data wystawienia">{formatDateTime(row.createdAt) || "—"}</div>
                      {row.printedAt ? <div className="mt-1 text-[11px] text-slate-600">Wydrukowano {formatDateTime(row.printedAt)}{row.printedBy ? ` · ${row.printedBy}` : ""}{row.lastPrintedAt && row.lastPrintedAt !== row.printedAt ? ` · ponownie ${formatDateTime(row.lastPrintedAt)}` : ""}</div> : null}
                      {row.status === "cancelled" && row.payload?.cancelledAt ? (
                        <div className="mt-1 max-w-[220px] text-[11px] text-red-700">
                          Anulowano: {[formatDateTime(row.payload.cancelledAt), row.payload.cancelledByName, row.payload.cancellationReason && [row.payload.cancellationCode, row.payload.cancellationReason].filter(Boolean).join(" – ")].filter(Boolean).join(" · ")}
                        </div>
                      ) : null}
                    </td>
                    <td className="p-3 font-mono text-xs">
                      {accessCodeOf(row) ? (
                        <span className="text-sm font-bold tracking-widest text-slate-900" title="PIN, którego pacjent używa np. w aptece">{accessCodeOf(row)}</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="p-3 text-xs max-w-xs">
                      {row.status !== "draft" && row.error?.message ? <><span className="text-red-700">{row.error.message}</span><EventNumber value={row.error.eventId} /></> : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="p-3">
                      {/* one fixed row: every button has its own place, so the rows line up */}
                      <div className="flex flex-wrap items-start gap-1 text-xs">
                        <Slot>{canPrint(row) && <button type="button" className={btn} onClick={() => setPreviewDoc(row)}>Podgląd PDF</button>}</Slot>
                        <Slot>{canPrint(row) && row.status !== "cancelled" && <button type="button" disabled={busy} className={btn} onClick={() => run(row.id, () => ehealthHelper.printDocument(row.service, row.id))}>Drukuj</button>}</Slot>
                        <Slot wide>{["prescription", "referral"].includes(row.service) && (row.ownedByMe || isAdmin || isReception) && (
                          <PatientSms documentId={row.id} refreshKey={row.status} cancelNotice={row.status === "cancelled"} iconSize={12} className={`inline-flex items-center gap-1 ${btn}`} />
                        )}</Slot>
                        <Slot>{(row.ownedByMe || isAdmin) && row.service !== "eligibility" && !["cancelled", "failed", "draft"].includes(row.status) && (
                          <button type="button" title="Udostępnij dokument personelowi przychodni" className={btn} onClick={() => setAccessDoc(row)}>
                            Udostępnij{row.sharedWith?.length ? ` (${row.sharedWith.length})` : ""}
                          </button>
                        )}</Slot>
                        <Slot>{user?.role === "doctor" && row.ownedByMe && row.service !== "eligibility" && !row.printOnly && row.visitId && row.patientId && (
                          <button type="button" className={btn} onClick={() => openCopy(row)}>Powiel</button>
                        )}</Slot>
                        <Slot>{canRetry(row) && (
                          <button
                            type="button"
                            disabled={busy}
                            className={`${btn} border-teal-700 text-teal-700`}
                            onClick={() =>
                              run(
                                row.id,
                                async () => {
                                  if (row.service === "prescription") await ehealthHelper.retryPrescription(row.id);
                                  else if (row.service === "referral") await ehealthHelper.retryReferral(row.id);
                                  else await ehealthHelper.retryEzla(row.id);
                                },
                                "Ponowiono"
                              )
                            }
                          >
                            Ponów
                          </button>
                        )}</Slot>
                        <Slot>{canCancel(row) && <button type="button" disabled={busy} className={`${btn} border-red-300 text-red-700`} onClick={() => openCancel(row)}>Anuluj</button>}</Slot>
                        <Slot>{isAdmin && !row.printOnly && (
                          <button type="button" className={btn} onClick={() => { ehealthHelper.logDocumentAction(row.id, "details"); setDetailsDoc(row); }}>Szczegóły techniczne</button>
                        )}</Slot>
                        <Slot>{row.visitId && !row.printOnly && !row.viewOnly && (
                          <Link
                            onClick={() => ehealthHelper.logDocumentAction(row.id, "open_visit")}
                            className={`${btn} inline-block`}
                            to={`/szczegoly-pacjenta/${row.patientId || ""}?appointmentId=${row.visitId}&ehealthDoc=${row.id}`}
                          >
                            Do wizyty
                          </Link>
                        )}</Slot>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length < total && (
            <div className="flex items-center justify-between border-t p-3 text-sm text-gray-600">
              <span>Pokazano {rows.length} z {total}</span>
              <button type="button" disabled={loadingMore} onClick={() => load(filters, true)} className="rounded-lg border border-teal-700 px-3 py-1.5 font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50">
                {loadingMore ? "Ładowanie…" : "Pokaż więcej"}
              </button>
            </div>
          )}
        </div>
      )}
      {previewDoc && <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />}
      {detailsDoc && <DocumentDetailsModal doc={detailsDoc} currentEnvironment={runtime?.environment || ""} onClose={() => setDetailsDoc(null)} />}
      {accessDoc && <DocumentAccessModal doc={accessDoc} onClose={() => setAccessDoc(null)} onChanged={() => load()} />}
      <CancelDocumentDialog document={cancelling} onClose={() => setCancelling(null)} onCancelled={() => load()} />
      {auditOpen && <AuditLogModal onClose={() => setAuditOpen(false)} />}
    </div>
  );
};

export default EhealthHistoryPage;
