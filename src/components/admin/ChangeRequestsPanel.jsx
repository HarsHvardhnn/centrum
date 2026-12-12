import appConfirm from "../ehealth/appConfirm";
import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { unwrapEhealthError } from "../../helpers/ehealthHelper";
import ehealthAdminHelper from "../../helpers/ehealthAdminHelper";

const MAIL_LABELS = { sent: "e-mail wysłany", failed: "e-mail nie został wysłany", pending: "e-mail w drodze", none: "brak adresu administratora" };

/** The doctors' "Zgłoś zmianę danych" requests: what they asked for, from whom, and whether it is dealt with. */
export default function ChangeRequestsPanel({ onCount }) {
  const [rows, setRows] = useState(null);

  const load = useCallback(() => {
    ehealthAdminHelper.getChangeRequests().then((res) => setRows(Array.isArray(res?.data) ? res.data : [])).catch(() => setRows([]));
  }, []);
  useEffect(load, [load]);
  // The row changes at once; the list is then read again.
  const mark = (id, status) => setRows((list) => (list || []).map((row) => (row.id === id ? { ...row, status, doneAt: new Date().toISOString() } : row)));

  const close = async (id) => {
    try {
      await ehealthAdminHelper.closeChangeRequest(id);
      toast.success("Zgłoszenie oznaczone jako załatwione.");
      mark(id, "done");
      load();
    } catch (err) {
      toast.error(`Nie udało się zmienić statusu. ${unwrapEhealthError(err).message || ""}`.trim());
    }
  };

  const reject = async (row) => {
    if (!(await appConfirm(`Odrzucić prośbę o zgodę (${row.doctorName})? Lekarz zostanie poinformowany.`, { title: "Odrzucenie prośby", confirmLabel: "Odrzuć" }))) return;
    try {
      await ehealthAdminHelper.rejectChangeRequest(row.id);
      toast.success("Prośba odrzucona – lekarz zostanie poinformowany.");
      mark(row.id, "rejected");
      load();
    } catch (err) {
      toast.error(`Nie udało się odrzucić prośby. ${unwrapEhealthError(err).message || ""}`.trim());
    }
  };

  const approve = async (row) => {
    if (!(await appConfirm(`Udzielić zgody na płatną licencję (${row.doctorName})? Lekarz będzie mógł korzystać z usługi do końca miesiąca.`, { title: "Zgoda na płatną licencję", confirmLabel: "Zatwierdź" }))) return;
    try {
      await ehealthAdminHelper.approveLicense(row.doctorId, row.service);
      toast.success("Zgoda udzielona – lekarz może już skorzystać z usługi w tym miesiącu.");
      mark(row.id, "done");
      load();
    } catch (err) {
      toast.error(`Nie udało się udzielić zgody. ${unwrapEhealthError(err).message || ""}`.trim());
    }
  };

  const open = (rows || []).filter((row) => row.status === "new").length;
  useEffect(() => { if (rows) onCount?.(open); }, [rows, open, onCount]);
  return (
    <div className="pt-6">
      <h3 className="text-sm font-semibold text-gray-800 mb-1">
        Zgłoszenia zmian danych od lekarzy
        {open > 0 && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">{open} do załatwienia</span>}
      </h3>
      <p className="text-xs text-gray-500 mb-3">Lekarz zgłasza zmianę w „Moje konto → Moje dane → Zgłoś zmianę danych”. Tu trafiają też prośby o zgodę na przekroczenie limitu licencji. Zgłoszenie jest zapisane tutaj niezależnie od e-maila.</p>
      {rows === null ? (
        <p className="text-xs text-gray-500">Ładuję…</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-gray-500">Brak zgłoszeń.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.id} className={`rounded-lg border p-3 text-sm ${row.status !== "new" ? "border-gray-200 bg-gray-50 text-gray-500" : "border-amber-200 bg-amber-50/50 text-gray-800"}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{row.doctorName || "—"}{row.npwz ? ` · PWZ ${row.npwz}` : ""}</span>
                <span className="text-[11px] text-gray-500">{new Date(row.createdAt).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw" })} · {MAIL_LABELS[row.mail] || row.mail}</span>
              </div>
              <p className="mt-1 whitespace-pre-wrap break-words">{row.message}</p>
              {row.mail === "failed" && <p className="mt-1 text-xs font-semibold text-rose-700">E-mail nie wysłany: {row.mailError || "brak szczegółów (zgłoszenie sprzed zapisywania powodu)"}</p>}
              <div className="mt-2 flex items-center gap-3 text-xs">
                <a href={`/konto/${row.doctorId}`} className="text-teal-700 hover:underline">Otwórz kartę konta →</a>
                {row.status === "new" ? (
                  <>
                    {row.kind === "license" ? (
                      <>
                        <button type="button" onClick={() => approve(row)} className="rounded-lg bg-teal-700 px-2 py-1 font-semibold text-white">Zatwierdź</button>
                        <button type="button" onClick={() => reject(row)} className="rounded-lg border border-rose-600 px-2 py-1 font-semibold text-rose-700">Odrzuć</button>
                      </>
                    ) : (
                      <button type="button" onClick={() => close(row.id)} className="rounded-lg border border-teal-700 px-2 py-1 font-semibold text-teal-800">Oznacz jako załatwione</button>
                    )}
                  </>
                ) : (
                  <span>{row.status === "rejected" ? "Odrzucone" : row.kind === "license" ? "Zatwierdzone" : "Załatwione"}{row.doneAt ? ` ${new Date(row.doneAt).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw" })}` : ""}{row.doneByName ? ` · ${row.doneByName}` : ""}</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
