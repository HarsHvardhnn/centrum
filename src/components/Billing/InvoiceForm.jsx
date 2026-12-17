import React, { useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import billingHelper from "../../helpers/billingHelper";
import patientService from "../../helpers/patientHelper";
import { fetchStaffPickerServices } from "../../helpers/userServiceHelper";
import { VAT_RATE_PRESETS, DEFAULT_VAT_EXEMPTION_TEXT, isZwTax, lineItemToInvoicePosition } from "../../utils/invoiceVat";

const PAYMENT_METHODS = [["cash", "Gotówka"], ["card", "Karta"], ["blik", "BLIK"], ["bank_transfer", "Przelew"], ["online", "Online"], ["package", "Pakiet / abonament"], ["insurance", "Ubezpieczenie"], ["other", "Inne"]];
const input = "w-full mt-0.5 px-2 py-1.5 border border-slate-300 rounded-md text-sm bg-white";
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" });
const ymd = (value) => (value ? String(value).slice(0, 10) : "");
const emptyLine = () => ({ name: "", quantity: 1, finalPrice: "", tax: "zw", unit: "szt.", kind: "additional", serviceId: null });
const EMPTY_BUYER = { company: false, name: "", taxNo: "", street: "", postCode: "", city: "", country: "PL", email: "", phone: "", person: "" };

function Field({ label, className = "", ...props }) {
  return (
    <label className={`block text-xs text-slate-500 ${className}`}>{label}
      <input className={input} {...props} />
    </label>
  );
}

/** Picks a patient and hands over their buyer data. */
function PatientPicker({ onPick }) {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (query.trim().length < 2) { setRows([]); return undefined; }
    let alive = true;
    const timer = setTimeout(() => {
      patientService.getSimpliefiedPatientsList({ search: query.trim(), limit: 8 })
        .then((res) => { const list = Array.isArray(res) ? res : res?.patients || res?.data || []; if (alive) setRows(list); })
        .catch(() => alive && setRows([]));
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [query]);
  const label = (p) => {
    const name = (typeof p.name === "string" ? p.name : `${p.name?.first || ""} ${p.name?.last || ""}`.trim()) || p.fullName || "Pacjent";
    const pesel = String(p.pesel || "").trim();
    return pesel ? `${name} (${pesel})` : name;
  };
  const pick = async (patient) => {
    const id = patient._id || patient.id || patient.patient_id;
    setQuery("");
    setRows([]);
    try {
      onPick(id, await billingHelper.getInvoiceBuyer(id));
    } catch (err) {
      toast.error(err?.response?.data?.message || "Nie udało się pobrać danych pacjenta.");
    }
  };
  return (
    <div className="relative">
      <Field label="Pacjent z listy" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Wpisz imię lub nazwisko…" />
      {rows.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-48 w-full overflow-auto rounded-md border bg-white shadow-lg">
          {rows.map((patient) => (
            <li key={patient._id || patient.id || patient.patient_id}>
              <button type="button" onClick={() => pick(patient)} className="block w-full px-3 py-2 text-left text-sm hover:bg-teal-50">{label(patient)}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The invoice form: a new invoice outside a visit, or (with `invoice`) the correction of an issued one.
 * Every field of the invoice except the seller can be changed.
 */
export default function InvoiceForm({ invoice = null, onSubmit, onCancel }) {
  const snap = invoice?.snapshot || null;
  const [patientId, setPatientId] = useState("");
  const [buyer, setBuyer] = useState(() => ({ ...EMPTY_BUYER, ...(snap?.buyer || {}) }));
  const [lines, setLines] = useState(() => (invoice?.lineItems?.length
    ? invoice.lineItems.map((line) => ({ ...line, tax: line.tax || "zw", listPrice: line.finalPrice }))
    : [emptyLine()]));
  const [form, setForm] = useState(() => ({
    number: snap?.number || "",
    place: snap?.place || "Skarżysko-Kamienna",
    issueDate: ymd(snap?.issueDate) || today(),
    sellDate: ymd(snap?.sellDate) || today(),
    paymentType: snap?.paymentType || "cash",
    paymentDueKind: snap?.paymentDueKind || "immediate",
    paymentDueDate: ymd(snap?.paymentDueDate),
    paidAmount: snap?.paidAmount ?? "",
    recipientName: snap?.recipientName || "",
    issuerName: snap?.issuerName || "",
    vatExemptionText: snap?.vatExemptionText || DEFAULT_VAT_EXEMPTION_TEXT,
    notes: invoice?.notes || "",
  }));
  const [services, setServices] = useState([]);
  const [saving, setSaving] = useState(false);
  // as on a visit: a new invoice shows the next free number, typed by hand only after "Edytuj numer"
  const [ownNumber, setOwnNumber] = useState(false);
  const [suggested, setSuggested] = useState("");

  useEffect(() => {
    if (invoice) return undefined;
    const [year, month] = form.issueDate.split("-").map(Number);
    if (!year || !month) return undefined;
    let alive = true;
    setSuggested("");
    billingHelper.suggestInvoiceId(month, year).then((next) => alive && setSuggested(next || "")).catch(() => {});
    return () => { alive = false; };
  }, [invoice, form.issueDate]);

  useEffect(() => { fetchStaffPickerServices().then(setServices).catch(() => setServices([])); }, []);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setB = (key) => (e) => setBuyer((b) => ({ ...b, [key]: e.target.value }));
  const setLine = (index, patch) => setLines((list) => list.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  const addFromPriceList = (id) => {
    const service = services.find((s) => String(s._id) === id);
    if (!service) return;
    const price = Number(String(service.price ?? "").replace(",", ".").replace(/[^\d.]/g, "")) || 0;
    const row = { ...emptyLine(), name: service.title, finalPrice: price, tax: service.tax || "zw", kind: "service", serviceId: service._id };
    setLines((list) => (list.length === 1 && !list[0].name && list[0].finalPrice === "" ? [row] : [...list, row]));
  };

  const total = useMemo(() => lines.reduce((sum, line) => sum + lineItemToInvoicePosition({ ...line, finalPrice: Number(line.finalPrice) || 0 }).totalPriceGross, 0), [lines]);
  const hasZw = lines.some((line) => isZwTax(line.tax));

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await onSubmit({
        ...form,
        // an untouched suggestion is not sent: the server gives out the number when the invoice is saved
        number: invoice || ownNumber ? form.number.trim() : "",
        patientId: patientId || undefined,
        buyer,
        lineItems: lines.map(({ listPrice, ...line }) => {
          const price = Number(line.finalPrice);
          // a discount given on the visit stays on the row unless the price is changed here
          const changed = listPrice === undefined || Number(listPrice) !== price;
          return { ...line, finalPrice: price, quantity: Number(line.quantity), ...(changed ? { basePrice: price, discount: 0 } : {}) };
        }),
      });
    } catch (err) {
      toast.error(err?.response?.data?.message || "Nie udało się zapisać faktury.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex min-h-full flex-col gap-4 px-4 pt-4">
      <section className="space-y-2 rounded-lg border p-3">
        <div className="flex flex-wrap items-center gap-4">
          <h4 className="text-sm font-semibold text-slate-800">Nabywca</h4>
          <label className="flex items-center gap-1 text-sm"><input type="radio" checked={!buyer.company} onChange={() => setBuyer((b) => ({ ...b, company: false }))} /> Osoba / pacjent</label>
          <label className="flex items-center gap-1 text-sm"><input type="radio" checked={Boolean(buyer.company)} onChange={() => setBuyer((b) => ({ ...b, company: true }))} /> Firma</label>
        </div>
        {!invoice && !buyer.company && <PatientPicker onPick={(id, data) => { setPatientId(id); setBuyer({ ...EMPTY_BUYER, ...data }); }} />}
        <div className="grid gap-2 sm:grid-cols-3">
          <Field className="sm:col-span-2" label={buyer.company ? "Nazwa firmy *" : "Imię i nazwisko *"} value={buyer.name} onChange={setB("name")} />
          <Field label={buyer.company ? "NIP *" : "NIP (opcjonalnie)"} value={buyer.taxNo} onChange={setB("taxNo")} />
          <Field label="Ulica i numer" value={buyer.street} onChange={setB("street")} />
          <Field label="Kod pocztowy" value={buyer.postCode} onChange={setB("postCode")} />
          <Field label="Miejscowość" value={buyer.city} onChange={setB("city")} />
          <Field label="E-mail" type="email" value={buyer.email} onChange={setB("email")} />
          <Field label="Telefon" value={buyer.phone} onChange={setB("phone")} />
          <Field label="Kraj" value={buyer.country} onChange={setB("country")} />
        </div>
      </section>

      <section className="space-y-2 rounded-lg border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-slate-800">Pozycje</h4>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Dodaj z cennika" className="max-w-[18rem] rounded-md border border-slate-300 px-2 py-1.5 text-sm" value="" onChange={(e) => addFromPriceList(e.target.value)}>
              <option value="">Dodaj z cennika…</option>
              {services.map((s) => <option key={s._id} value={s._id}>{s.title} — {s.price} zł</option>)}
            </select>
            <button type="button" onClick={() => setLines((list) => [...list, emptyLine()])} className="inline-flex items-center gap-1 rounded-md border px-2 py-1.5 text-sm"><Plus size={14} /> Pozycja ręczna</button>
          </div>
        </div>
        {lines.map((line, index) => (
          <div key={index} className="grid grid-cols-12 items-end gap-2">
            <Field className="col-span-12 sm:col-span-5" label="Nazwa" value={line.name} onChange={(e) => setLine(index, { name: e.target.value })} />
            <Field className="col-span-3 sm:col-span-2" label="Ilość" type="number" min="0.01" step="0.01" value={line.quantity} onChange={(e) => setLine(index, { quantity: e.target.value })} />
            <Field className="col-span-4 sm:col-span-2" label="Cena brutto (zł)" type="number" min="0" step="0.01" value={line.finalPrice} onChange={(e) => setLine(index, { finalPrice: e.target.value })} />
            <label className="col-span-4 block text-xs text-slate-500 sm:col-span-2">VAT
              <select className={input} value={line.tax} onChange={(e) => setLine(index, { tax: e.target.value })}>
                {VAT_RATE_PRESETS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                {!VAT_RATE_PRESETS.some((o) => o.value === line.tax) && <option value={line.tax}>{line.tax}%</option>}
              </select>
            </label>
            <button type="button" aria-label="Usuń pozycję" disabled={lines.length === 1} onClick={() => setLines((list) => list.filter((_, i) => i !== index))} className="col-span-1 mb-1.5 text-rose-600 disabled:opacity-30"><Trash2 size={16} /></button>
          </div>
        ))}
        <p className="text-right text-sm font-semibold">Razem brutto: {total.toFixed(2).replace(".", ",")} zł</p>
      </section>

      <section className="grid gap-2 rounded-lg border p-3 sm:grid-cols-3">
        {invoice ? (
          <Field label="Numer (N/MM/RRRR)" value={form.number} onChange={set("number")} />
        ) : (
          <div>
            <label className="block text-xs text-slate-500" htmlFor="new-invoice-number">Numer (N/MM/RRRR)</label>
            <div className="mt-0.5 flex items-center gap-1.5">
              <input id="new-invoice-number" className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm read-only:bg-slate-50" readOnly={!ownNumber} value={ownNumber ? form.number : suggested} onChange={set("number")} />
              <button type="button" onClick={() => { setOwnNumber(!ownNumber); setForm((f) => ({ ...f, number: suggested })); }} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-teal-200 px-2 py-1.5 text-xs text-teal-700 hover:bg-teal-50">
                {ownNumber ? "Kolejny" : <><Pencil size={14} /> Edytuj numer</>}
              </button>
            </div>
          </div>
        )}
        <Field label="Data wystawienia" type="date" required value={form.issueDate} onChange={set("issueDate")} />
        <Field label="Data sprzedaży" type="date" required value={form.sellDate} onChange={set("sellDate")} />
        <label className="block text-xs text-slate-500">Metoda płatności
          <select className={input} value={form.paymentType} onChange={set("paymentType")}>{PAYMENT_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label className="block text-xs text-slate-500">Termin płatności
          <select className={input} value={form.paymentDueKind} onChange={set("paymentDueKind")}>
            <option value="immediate">Natychmiast (zapłacono)</option><option value="7">7 dni</option><option value="14">14 dni</option><option value="other">Inna data</option>
          </select>
        </label>
        {form.paymentDueKind === "other" && <Field label="Data płatności" type="date" value={form.paymentDueDate} onChange={set("paymentDueDate")} />}
        {form.paymentDueKind !== "immediate" && <Field label="Zapłacono (zł)" type="number" min="0" step="0.01" value={form.paidAmount} onChange={set("paidAmount")} />}
        <Field label="Miejsce" value={form.place} onChange={set("place")} />
        <Field label="Odbiorca (opcjonalnie)" value={form.recipientName} onChange={set("recipientName")} />
        <Field label="Wystawca (opcjonalnie)" value={form.issuerName} onChange={set("issuerName")} />
        {hasZw && <Field className="sm:col-span-3" label="Podstawa zwolnienia z VAT" value={form.vatExemptionText} onChange={set("vatExemptionText")} />}
        <Field className="sm:col-span-3" label="Uwagi (wewnętrzne)" value={form.notes} onChange={set("notes")} />
      </section>

      <div className="sticky bottom-0 z-20 -mx-4 mt-auto flex justify-end gap-2 rounded-b-2xl border-t bg-white px-4 py-3">
        <button type="button" onClick={onCancel} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">Anuluj</button>
        <button type="submit" disabled={saving} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
          {saving ? "Zapisywanie…" : invoice ? "Zapisz zmiany" : "Wystaw fakturę"}
        </button>
      </div>
    </form>
  );
}
