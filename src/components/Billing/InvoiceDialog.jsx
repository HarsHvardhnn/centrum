import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Mail, Pencil, Printer, X } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import billingHelper, { OPEN_INVOICE_EVENT, INVOICE_SAVED_EVENT, sentByEmailText } from "../../helpers/billingHelper";
import { useUser } from "../../context/userContext";
import InvoiceForm from "./InvoiceForm";

const stamp = (value) => new Date(value).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const button = "inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50";

function Shell({ title, onClose, children }) {
  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 p-2 sm:p-4">
      <div role="dialog" aria-label={title} className="flex h-[94vh] w-full max-w-4xl flex-col rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="text-base font-bold text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Zamknij" className="rounded p-1 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Preview of an issued invoice inside the app, with print, download, e-mail and (administrator) correction. */
function InvoiceView({ billId, startWithEmail, startInEdit, onClose }) {
  const { user } = useUser();
  const queryClient = useQueryClient();
  const staff = user?.role === "admin" || user?.role === "receptionist";
  const [info, setInfo] = useState(null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(startInEdit);
  const [emailOpen, setEmailOpen] = useState(startWithEmail);
  const [email, setEmail] = useState("");
  const [mailPreview, setMailPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [sending, setSending] = useState(false);
  const frame = useRef(null);
  const urlRef = useRef("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [details, blob] = await Promise.all([staff ? billingHelper.getInvoiceInfo(billId) : null, billingHelper.fetchInvoicePdfBlob(billId)]);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
      setUrl(urlRef.current);
      setInfo(details);
      setEmail(details?.defaultEmail || "");
    } catch (err) {
      setError(err?.response?.data?.message || "Nie udało się otworzyć faktury.");
    }
  }, [billId, staff]);
  useEffect(() => { load(); return () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }; }, [load]);

  const refreshLists = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ["billing-list"] }),
    queryClient.invalidateQueries({ predicate: (q) => JSON.stringify(q.queryKey).includes(billId) }),
  ]);

  const save = async (payload) => {
    const res = await billingHelper.editInvoice(billId, payload);
    toast.success(res?.message || "Faktura poprawiona");
    setEditing(false);
    await load();
    // a settlement window open underneath must show the corrected data too
    await refreshLists();
    window.dispatchEvent(new CustomEvent(INVOICE_SAVED_EVENT, { detail: { billId } }));
  };

  const showMailPreview = async () => {
    setLoadingPreview(true);
    try {
      setMailPreview(await billingHelper.previewInvoiceEmail(billId, email.trim()));
    } catch (err) {
      toast.error(err?.response?.data?.message || "Nie udało się przygotować podglądu e-maila.");
    } finally {
      setLoadingPreview(false);
    }
  };

  const send = async (event) => {
    event.preventDefault();
    setSending(true);
    try {
      const res = await billingHelper.sendInvoiceEmail(billId, email.trim());
      toast.success(res?.message || "Faktura wysłana");
      setEmailOpen(false);
      refreshLists();
      setInfo(await billingHelper.getInvoiceInfo(billId));
    } catch (err) {
      toast.error(err?.response?.data?.message || "Nie udało się wysłać faktury.");
    } finally {
      setSending(false);
    }
  };

  const number = info?.snapshot?.number || "";
  const last = info?.emails?.[info.emails.length - 1];

  return (
    <Shell title={number ? `Faktura ${number}` : "Faktura"} onClose={onClose}>
      {editing && info ? (
        <div className="flex-1 overflow-y-auto"><InvoiceForm invoice={info} onSubmit={save} onCancel={() => setEditing(false)} /></div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
            <button type="button" className={button} disabled={!url} onClick={() => { frame.current?.contentWindow?.focus(); frame.current?.contentWindow?.print(); }}><Printer size={15} /> Drukuj</button>
            <a className={`${button} ${url ? "" : "pointer-events-none opacity-50"}`} href={url || undefined} download={`faktura_${(number || "cm7").replace(/\//g, "_")}.pdf`}><Download size={15} /> Pobierz</a>
            {staff && <button type="button" className={button} disabled={!info} onClick={() => setEmailOpen((v) => !v)}><Mail size={15} /> Wyślij e-mailem</button>}
            {user?.role === "admin" && <button type="button" className={button} disabled={!info} onClick={() => setEditing(true)}><Pencil size={15} /> Edytuj</button>}
            {last && <span className="text-xs font-semibold text-emerald-700">{sentByEmailText(last)}</span>}
          </div>
          {emailOpen && info && (
            <form onSubmit={send} className="flex flex-wrap items-end gap-2 border-b bg-slate-50 px-4 py-2">
              <label className="min-w-[16rem] flex-1 text-xs text-slate-500">Adres e-mail
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
              </label>
              <button type="button" disabled={loadingPreview} onClick={showMailPreview} className={button}>{loadingPreview ? "Ładowanie…" : "Podgląd e-maila"}</button>
              <button type="submit" disabled={sending} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{sending ? "Wysyłanie…" : "Wyślij"}</button>
            </form>
          )}
          {mailPreview && (
            <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" onClick={() => setMailPreview(null)}>
              <div className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
                <div className="space-y-0.5 border-b px-4 py-3 text-sm">
                  <p><span className="text-slate-500">Do:</span> {email.trim() || "—"}</p>
                  <p><span className="text-slate-500">Kopia (UDW):</span> {mailPreview.copyTo || "—"}</p>
                  <p><span className="text-slate-500">Temat:</span> <b>{mailPreview.subject}</b></p>
                  <p><span className="text-slate-500">Załącznik:</span> {mailPreview.attachment}</p>
                </div>
                <iframe title="Podgląd e-maila" sandbox="" srcDoc={mailPreview.html} className="h-[28rem] w-full flex-1 border-0 bg-white" />
                <div className="flex justify-end border-t px-4 py-2">
                  <button type="button" className={button} onClick={() => setMailPreview(null)}>Zamknij</button>
                </div>
              </div>
            </div>
          )}
          <div className="min-h-0 flex-1 bg-slate-100">
            {error ? <p className="p-6 text-sm text-rose-700">{error}</p> : url ? <iframe ref={frame} title="Podgląd faktury" src={url} className="h-full w-full border-0 bg-white" /> : <p className="p-6 text-sm text-slate-500">Ładowanie…</p>}
          </div>
          {info?.history?.length > 0 && (
            <div className="max-h-24 overflow-y-auto border-t px-4 py-2 text-xs text-slate-600">
              <p className="font-semibold">Historia zmian</p>
              {info.history.map((entry, i) => <p key={i}>{stamp(entry.at)} · {entry.byName || "—"} · {entry.changes}</p>)}
            </div>
          )}
        </>
      )}
    </Shell>
  );
}

/** A new invoice that belongs to no visit (administrator). */
export function NewInvoiceDialog({ onClose }) {
  const queryClient = useQueryClient();
  const create = async (payload) => {
    const res = await billingHelper.createInvoiceOutsideVisit(payload);
    toast.success(res?.message || "Faktura wystawiona");
    queryClient.invalidateQueries({ queryKey: ["billing-list"] });
    onClose(res?.data?.billId);
  };
  return (
    <Shell title="Wystaw fakturę" onClose={() => onClose()}>
      <div className="flex-1 overflow-y-auto"><InvoiceForm onSubmit={create} onCancel={() => onClose()} /></div>
    </Shell>
  );
}

/** Mounted once: every "Podgląd faktury" in the app opens here. */
export default function InvoiceDialogHost() {
  const [open, setOpen] = useState(null);
  useEffect(() => {
    const show = (event) => setOpen(event.detail);
    window.addEventListener(OPEN_INVOICE_EVENT, show);
    return () => window.removeEventListener(OPEN_INVOICE_EVENT, show);
  }, []);
  if (!open) return null;
  return <InvoiceView key={open.billId} billId={open.billId} startWithEmail={Boolean(open.email)} startInEdit={Boolean(open.edit)} onClose={() => setOpen(null)} />;
}
