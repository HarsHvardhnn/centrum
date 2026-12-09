import React, { useState } from "react";
import { createPortal } from "react-dom";
import { Eraser } from "lucide-react";

/**
 * „Wyczyść formularz” in the footer of every issuing module. Asks first, then `onConfirm` deletes the saved draft
 * and puts the form back with fresh data of the visit and the patient.
 */
export default function ClearFormButton({ onConfirm, className = "" }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAsking(true)} className={`inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 ${className}`}>
        <Eraser size={13} /> Wyczyść formularz
      </button>
      {asking && createPortal(
        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/60 p-3" onClick={(e) => e.stopPropagation()}>
          <div role="alertdialog" aria-label="Wyczyść formularz" className="w-full max-w-sm rounded-2xl bg-white p-5 text-left shadow-2xl">
            <h3 className="text-sm font-bold text-slate-900">Wyczyścić formularz?</h3>
            <p className="mt-2 text-xs text-slate-600">Wpisane dane i zapisany szkic zostaną usunięte, a formularz wczyta się od nowa z danymi wizyty i pacjenta. Nic nie zostanie wysłane do P1.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setAsking(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700">Anuluj</button>
              <button type="button" onClick={() => { setAsking(false); onConfirm(); }} className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white">Wyczyść</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
