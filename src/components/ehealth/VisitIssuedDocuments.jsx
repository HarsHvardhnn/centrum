import PatientSms from "./PatientSms";
import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSearchParams } from "react-router-dom";
import ehealthHelper, { unwrapEhealthError, PRINTED_EVENT } from "../../helpers/ehealthHelper";
import { isAttempt, SERVICE_LABELS, accessCodeOf, canCancel, canPrint } from "./ehealthStatus";
import { formatDateTime, formatPeriod } from "./ezlaFormat";
import CancelDocumentDialog from "./CancelDocumentDialog";
import EventNumber from "./EventNumber";
import useEhealthRuntime from "../../hooks/useEhealthRuntime";
import { useUser } from "../../context/userContext";
import { DocumentAccessModal } from "./EhealthShareAndAuditModals";

function statusView(status, service) {
  if (service === "referral") {
    if (status === "cancelled") return { label: "Anulowane", className: "bg-red-50 text-red-700" };
    if (status === "issued" || status === "submitted") return { label: "Wystawione", className: "bg-emerald-50 text-emerald-700" };
    if (status === "failed" || status === "retry") return { label: "Nieudane – nie wysłano", className: "bg-red-50 text-red-700" };
  }
  if (service === "ezla") {
    if (status === "cancelled") return { label: "Anulowane", className: "bg-red-50 text-red-700" };
    if (status === "issued" || status === "submitted") return { label: "Wysłane do ZUS", className: "bg-emerald-50 text-emerald-700" };
    if (status === "draft") return { label: "Sprawdzone, niewysłane", className: "bg-amber-50 text-amber-800" };
    if (status === "failed" || status === "retry") return { label: "Nieudane – nie wysłano", className: "bg-red-50 text-red-700" };
  }
  if (status === "cancelled") return { label: "Anulowana w P1", className: "bg-red-50 text-red-700" };
  if (status === "issued" || status === "submitted" || status === "confirmed") {
    return { label: "Wystawiona w P1", className: "bg-emerald-50 text-emerald-700" };
  }
  if (status === "draft") return { label: "Sprawdzona, niewysłana", className: "bg-amber-50 text-amber-800" };
  if (status === "failed" || status === "retry") return { label: "Błąd wysyłki", className: "bg-red-50 text-red-700" };
  return { label: status || "—", className: "bg-gray-100 text-gray-600" };
}

/** Only checked, never sent: not a document of the patient. */

const needsPrintout = (row) =>
  row.service === "ezla" && ["submitted", "issued"].includes(row.status) && !isAttempt(row)
  && (row.payload?.doNotSend || (row.payload?.payers || []).some((p) => p.hasPue === false));

/**
 * The last day a prescription can be filled: 365 days for an annual one, 7 for an antibiotic taken by mouth or
 * injected, otherwise 30, counted from the day of issue or from "Data realizacji od" when that is later.
 */
function validUntilOf(item, issuedAt) {
  const issued = String(issuedAt || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issued)) return "";
  const from = item.realizationFrom && String(item.realizationFrom) > issued ? String(item.realizationFrom).slice(0, 10) : issued;
  const days = item.annual ? 365 : item.drug?.shortValidity ? 7 : 30;
  const end = new Date(`${from}T12:00:00Z`);
  end.setUTCDate(end.getUTCDate() + days);
  return end.toLocaleDateString("pl-PL", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });
}

function summaryOf(row) {
  const payload = row.payload || {};
  if (row.service === "prescription") {
    const items = Array.isArray(payload.items) && payload.items.length ? payload.items : payload.drug ? [payload] : [];
    const line = items
      .map((item) => {
        const name = item.drug?.name || item.recipeText || item.name || "";
        if (!name) return "";
        const type = [item.category || item.drug?.kdlek || "", item.annual ? "roczna" : ""].filter(Boolean).join(", ");
        const until = validUntilOf(item, row.createdAt ? new Date(row.createdAt).toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" }) : "");
        return `${name}${item.quantity ? ` (${item.quantity} op.)` : ""}${type ? ` · ${type}` : ""}${until ? ` · ważna do ${until}` : ""}`;
      })
      .filter(Boolean)
      .join(", ");
    return line;
  }
  if (row.service === "referral") {
    return [payload.title, payload.icd10Code].filter(Boolean).join(" · ");
  }
  if (row.service === "ezla") {
    const period = formatPeriod(payload.from, payload.to);
    const number = payload.refs?.ezlaNumber ? `${payload.refs.ezlaSeries || ""} ${payload.refs.ezlaNumber}`.trim() : "";
    const issued = formatDateTime(row.createdAt);
    return [
      number && `Nr ${number}`,
      period && `niezdolność do pracy ${period}`,
      payload.icd10 && `ICD-10 ${payload.icd10}`,
      payload.payers?.map((p) => p.name).filter(Boolean).join(", "),
      issued && `${isAttempt(row) ? "sprawdzono" : row.status === "failed" ? "próba" : "wystawiono"} ${issued}`,
    ].filter(Boolean).join(" · ");
  }
  return "";
}

function titleOf(service, index) {
  const name = SERVICE_LABELS[service] || "Dokument";
  return `${name} #${index + 1}`;
}

const VisitIssuedDocuments = ({ service, visitId, patientId, refreshKey = 0, onCopy, onChanged }) => {
  const [rows, setRows] = useState([]);
  const [busyId, setBusyId] = useState("");
  const [cancelling, setCancelling] = useState(null);
  const [sharing, setSharing] = useState(null);
  const { user } = useUser();
  const { production } = useEhealthRuntime();

  const load = async () => {
    if (!visitId) {
      setRows([]);
      return;
    }
    try {
      const res = await ehealthHelper.history({ visitId, patientId: patientId || undefined, service });
      const list = Array.isArray(res?.data) ? res.data : [];
      setRows(list.filter((row) => row.service === service));
    } catch (err) {
      toast.error(unwrapEhealthError(err).message);
    }
  };

  useEffect(() => {
    load();
  }, [visitId, patientId, service, refreshKey]);

  const run = async (id, fn, okMessage) => {
    try {
      setBusyId(id);
      await fn();
      if (okMessage) toast.success(okMessage);
      onChanged?.();
    } catch (err) {
      toast.error(unwrapEhealthError(err).message || err.message);
    } finally {
      setBusyId("");
    }
  };

  // Printed from anywhere (result screen, this list): the badge changes without a reload; the name comes with the next read.
  useEffect(() => {
    const onPrinted = (event) => {
      const { id, at } = event.detail || {};
      setRows((prev) => (prev.some((row) => String(row.id) === String(id)) ? prev.map((row) => (String(row.id) === String(id) ? { ...row, printedAt: row.printedAt || at, lastPrintedAt: at } : row)) : prev));
    };
    window.addEventListener(PRINTED_EVENT, onPrinted);
    return () => window.removeEventListener(PRINTED_EVENT, onPrinted);
  }, []);

  const [searchParams] = useSearchParams();
  const focusId = searchParams.get("ehealthDoc");
  useEffect(() => {
    if (!focusId || !rows.some((row) => String(row.id) === String(focusId))) return;
    const node = document.getElementById(`ehealth-doc-${focusId}`);
    node?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focusId, rows]);

  if (!rows.length) {
    return <p className="text-xs text-gray-400">Brak dokumentów tej wizyty.</p>;
  }
  const documents = rows.filter((row) => !isAttempt(row));
  const attempts = production ? [] : rows.filter(isAttempt);

  return (
    <>
    <ul className="space-y-2">
      {documents.map((row, index) => {
        const badge = statusView(row.status, row.service);
        const code = accessCodeOf(row);
        const summary = summaryOf(row);
        const busy = busyId === row.id;
        const cancelled = row.status === "cancelled";
        const ezla = row.service === "ezla";
        // one height for every button of the row, so none is stretched into a tile
        const buttonClass = "inline-flex h-8 items-center justify-center whitespace-nowrap px-3 text-xs border border-gray-200 rounded-md bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50";
        const canShare = !cancelled && (row.ownedByMe || user?.role === "admin") && !["failed", "retry", "draft"].includes(row.status);
        const smsRow = !cancelled && !ezla && !["failed", "retry"].includes(row.status);
        return (
          <li
            key={row.id}
            id={`ehealth-doc-${row.id}`}
            className={`rounded-lg border bg-white px-3 py-2.5 ${String(row.id) === String(focusId) ? "border-teal-500 ring-2 ring-teal-200" : "border-gray-200"}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-gray-900">{titleOf(service, documents.length - 1 - index)}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${badge.className}`}>{badge.label}</span>
                  {needsPrintout(row) && (row.printedAt
                    ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">Wymagany wydruk · wydrukowano {formatDateTime(row.printedAt)}{row.lastPrintedAt && row.lastPrintedAt !== row.printedAt ? ` · ponownie ${formatDateTime(row.lastPrintedAt)}` : ""}</span>
                    : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">Wymagany wydruk · jeszcze nie drukowano</span>)}
                  {code && <span className="text-xs text-gray-600">Kod dostępu: <span className="font-mono font-semibold">{code}</span></span>}
                </div>
                {summary && <p className="text-xs text-gray-600 mt-1">{summary}</p>}
                {row.error?.message && (
                  <p className={`text-[11px] mt-1 ${row.status === "draft" ? "text-amber-800" : "text-red-700"}`}>{row.error.message}</p>
                )}
                {row.service === "prescription" && <EventNumber value={row.error?.eventId} />}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              {onCopy && !row.printOnly && (
                <button type="button" className={buttonClass} onClick={() => onCopy(row)}>
                  {row.service !== "prescription" ? "Powiel" : row.status === "failed" || row.status === "retry" ? "Popraw" : "Powiel receptę"}
                </button>
              )}
              {row.service === "prescription" && code && !cancelled && (
                <button type="button" className={buttonClass} onClick={() => navigator.clipboard.writeText(code).then(() => toast.success("Skopiowano kod dostępu"))}>Kopiuj kod</button>
              )}
              {canPrint(row) && (
                <button
                  type="button"
                  disabled={busy}
                  className={buttonClass}
                  onClick={() => run(row.id, () => ehealthHelper.previewDocument(row.service, row.id))}
                >
                  Podgląd PDF
                </button>
              )}
              {canPrint(row) && !cancelled && (
                <button
                  type="button"
                  disabled={busy}
                  className={buttonClass}
                  onClick={() => run(row.id, () => ehealthHelper.printDocument(row.service, row.id).then(() => load()))}
                >
                  Drukuj
                </button>
              )}
              {canShare && (
                <button type="button" className={buttonClass} title="Udostępnij dokument osobie z personelu" onClick={() => setSharing(row)}>
                  Udostępnij{row.sharedWith?.length ? ` (${row.sharedWith.length})` : ""}
                </button>
              )}
              {canCancel(row) && (
                <button
                  type="button"
                  disabled={busy}
                  className="ml-auto inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md border border-red-200 px-3 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                  onClick={() => setCancelling(row)}
                >
                  Anuluj
                </button>
              )}
            </div>
            {/* Row 2: the SMS button (small) and its status in one line. A refused document has no code to send. */}
            {smsRow && (
              <div className="mt-1.5">
                <PatientSms documentId={row.id} refreshKey={row.status} iconSize={11} inline className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md border border-gray-200 bg-white px-2 text-[11px] text-gray-700 hover:bg-gray-50 disabled:opacity-50" />
              </div>
            )}
            {cancelled && ["prescription", "referral"].includes(row.service) && (
              <div className="mt-1.5"><PatientSms documentId={row.id} refreshKey={row.status} iconSize={11} inline cancelNotice emptyLabel="Informacja o anulowaniu: nie wysyłano" className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md border border-gray-200 bg-white px-2 text-[11px] text-gray-700 hover:bg-gray-50 disabled:opacity-50" /></div>
            )}
            {cancelled && row.payload?.cancelledAt && (
              <p className="mt-1 text-[11px] text-red-700">
                Anulowano {formatDateTime(row.payload.cancelledAt)}{row.payload.cancelledByName ? ` · ${row.payload.cancelledByName}` : ""}{row.payload.cancellationReason ? ` · powód: ${[row.payload.cancellationCode, row.payload.cancellationReason].filter(Boolean).join(" – ")}` : ""}
              </p>
            )}
          </li>
        );
      })}
    </ul>
    {attempts.length > 0 && (
      <details className="mt-2 rounded-lg border border-dashed border-gray-300 px-3 py-2">
        <summary className="cursor-pointer text-xs font-semibold text-gray-500">Próby testowe ({attempts.length}) – tylko sprawdzone, niewysłane</summary>
        <ul className="mt-2 space-y-1">
          {attempts.map((row) => (
            <li key={row.id} id={`ehealth-doc-${row.id}`} className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
              <span>{summaryOf(row) || formatDateTime(row.createdAt)}</span>
              {onCopy && <button type="button" className="rounded-md border border-gray-200 bg-white px-2 py-0.5" onClick={() => onCopy(row)}>Powiel</button>}
            </li>
          ))}
        </ul>
      </details>
    )}
    {sharing && <DocumentAccessModal doc={sharing} onClose={() => setSharing(null)} onChanged={() => load()} />}
    <CancelDocumentDialog document={cancelling} onClose={() => setCancelling(null)} onCancelled={() => { load(); onChanged?.(); }} />
    </>
  );
};

export default VisitIssuedDocuments;
