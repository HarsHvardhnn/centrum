import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

/** The app's own confirmation window in place of the browser's: `if (!(await appConfirm("…"))) return;` */
export default function appConfirm(message, { title = "Potwierdź", confirmLabel = "Potwierdź", typeToConfirm = "" } = {}) {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (answer) => {
      root.unmount();
      host.remove();
      resolve(answer);
    };
    root.render(<ConfirmWindow title={title} message={message} confirmLabel={confirmLabel} typeToConfirm={typeToConfirm} onDone={done} />);
  });
}

function ConfirmWindow({ title, message, confirmLabel, typeToConfirm, onDone }) {
  const [typed, setTyped] = useState("");
  const ready = !typeToConfirm || typed.trim().toUpperCase() === typeToConfirm;
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onDone(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);
  return (
    <div className="fixed inset-0 z-[400] flex items-center justify-center bg-slate-900/60 p-3">
      <div role="alertdialog" aria-label={title} className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
        <h3 className="text-base font-bold text-slate-900">{title}</h3>
        <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{message}</p>
        {typeToConfirm && (
          <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} aria-label={`Wpisz ${typeToConfirm}`} placeholder={typeToConfirm} className="mt-3 w-full rounded-lg border border-slate-300 p-2 text-sm" />
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" autoFocus={!typeToConfirm} onClick={() => onDone(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">Anuluj</button>
          <button type="button" disabled={!ready} onClick={() => onDone(true)} className="rounded-xl bg-[#0D5C46] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
