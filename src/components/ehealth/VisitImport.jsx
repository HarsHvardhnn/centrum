import React, { useState } from "react";
import { Stethoscope } from "lucide-react";

/**
 * "Pobierz z wizyty": every code written on the visit, with check boxes. Headings (ICD-10 ranges, ICD-9
 * groups) are greyed. With `withMain` the doctor also marks which diagnosis is the main one.
 */
export default function VisitImport({ rows, isHeading, headingNote, taken = [], withMain = false, onlyMain = false, mainCode = "", mainDefault = "", limit = 5, onApply }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState([]);
  const [main, setMain] = useState("");
  const list = (rows || []).filter((row) => row.code);
  if (!list.length) return null;
  const free = list.filter((row) => !isHeading(row) && !taken.includes(row.code));

  const start = () => {
    const first = mainCode || (free.find((row) => row.code === mainDefault) || free[0])?.code || "";
    // With `onlyMain` nothing but the main diagnosis is ticked: the doctor adds the others that belong here.
    setPicked(onlyMain ? (mainCode ? [] : [first]) : free.map((row) => row.code));
    setMain(first);
    setOpen(true);
  };
  const toggle = (code) => setPicked((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  const room = limit - taken.length;
  const apply = () => {
    const chosen = free.filter((row) => picked.includes(row.code) || (withMain && row.code === main));
    onApply(chosen.slice(0, Math.max(room, 0)), withMain ? main : "");
    setOpen(false);
  };

  return (
    <div className="space-y-1">
      <button type="button" onClick={() => (open ? setOpen(false) : start())} className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0D5C46]">
        <Stethoscope size={12} /> Pobierz z wizyty
      </button>
      {open && (
        <div className="rounded-xl border border-slate-200 bg-white p-2 text-xs font-normal">
          <ul className="space-y-1">
            {list.map((row) => {
              const heading = isHeading(row);
              const added = taken.includes(row.code);
              return (
                <li key={row.code} className={`flex items-center gap-2 ${heading || added ? "text-slate-400" : "text-slate-800"}`}>
                  <input type="checkbox" aria-label={`Wybierz ${row.code}`} disabled={heading || added} checked={added || picked.includes(row.code)} onChange={() => toggle(row.code)} />
                  <span className="font-mono font-bold">{row.code}</span>
                  <span className="min-w-0 flex-1 truncate">{row.name}</span>
                  {heading && <span className="shrink-0">{headingNote}</span>}
                  {added && <span className="shrink-0">już dodane</span>}
                  {withMain && !heading && !added && (
                    <label className="flex shrink-0 items-center gap-1">
                      <input type="radio" name="visit-main" checked={main === row.code} disabled={Boolean(mainCode)} onChange={() => { setMain(row.code); if (onlyMain) setPicked((prev) => [...prev.filter((c) => c !== main), row.code]); }} /> główne
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg border px-2.5 py-1 font-semibold">Zamknij</button>
            <button type="button" disabled={!free.length || room <= 0} onClick={apply} className="rounded-lg bg-[#0D5C46] px-2.5 py-1 font-semibold text-white disabled:opacity-40">Dodaj wybrane</button>
          </div>
        </div>
      )}
    </div>
  );
}
