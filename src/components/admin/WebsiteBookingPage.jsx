import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { apiCaller } from "../../utils/axiosInstance";

/** Which doctor calendars the clinic's website may book (the "online booking" switch of the website API). */
export default function WebsiteBookingPage() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [filter, setFilter] = useState("");

  const load = async () => {
    try {
      const res = await apiCaller("GET", "/api/admin/website-calendars");
      setRows(res.data?.calendars || []);
      setEnabled(res.data?.enabled !== false);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Nie udało się pobrać kalendarzy.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const toggle = async (row) => {
    setBusyId(row.id);
    try {
      await apiCaller("PATCH", `/api/admin/website-calendars/${row.id}`, { onlineBooking: !row.onlineBooking });
      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, onlineBooking: !row.onlineBooking } : r)));
      toast.success(!row.onlineBooking ? `${row.name}: rezerwacje ze strony włączone.` : `${row.name}: rezerwacje ze strony wyłączone.`);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Nie udało się zapisać.");
    } finally {
      setBusyId("");
    }
  };

  const shown = rows.filter((r) => !filter.trim() || `${r.name} ${r.id}`.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <div className="container mx-auto p-6 max-w-4xl">
      <h1 className="text-xl font-bold text-gray-900">Rezerwacje ze strony internetowej</h1>
      <p className="mt-1 text-sm text-gray-600">
        Strona oferuje terminy tylko w kalendarzach, które są aktywne i mają włączone „Rezerwacje ze strony”. Wyłączenie ukrywa lekarza na stronie – nie zmienia jego grafiku w CM7Med.
      </p>
      {!enabled && <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Interfejs rezerwacji ze strony nie jest włączony na tym serwerze.</p>}
      <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Szukaj lekarza" className="mt-4 w-full max-w-sm rounded-lg border p-2 text-sm" />
      <div className="mt-3 overflow-hidden rounded-lg border bg-white">
        {loading ? (
          <p className="p-4 text-sm text-gray-500">Wczytywanie…</p>
        ) : shown.length === 0 ? (
          <p className="p-4 text-sm text-gray-500">Brak kalendarzy.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-500">
              <tr><th className="p-3">Kalendarz</th><th className="p-3">ID</th><th className="p-3">Konto</th><th className="p-3 text-right">Rezerwacje ze strony</th></tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.id} className="border-t">
                  <td className="p-3 font-medium text-gray-900">{row.name}</td>
                  <td className="p-3 font-mono text-xs text-gray-600">{row.id}</td>
                  <td className="p-3">{row.active ? "aktywne" : <span className="text-amber-700">nieaktywne</span>}</td>
                  <td className="p-3 text-right">
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input type="checkbox" checked={row.onlineBooking} disabled={busyId === row.id} onChange={() => toggle(row)} />
                      <span className={row.onlineBooking ? "font-semibold text-emerald-700" : "text-gray-500"}>{row.onlineBooking ? "włączone" : "wyłączone"}</span>
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
