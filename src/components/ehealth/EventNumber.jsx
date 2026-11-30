import React from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";

/** The number that links an error on the screen to the server log; support asks for it. */
export default function EventNumber({ value }) {
  if (!value) return null;
  return (
    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
      <span className="break-all">Numer zdarzenia: <span className="font-mono">{value}</span></span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          navigator.clipboard.writeText(value).then(() => toast.success("Skopiowano numer zdarzenia"));
        }}
        className="inline-flex items-center gap-1 font-semibold text-[#0D5C46]"
      >
        <Copy size={12} /> Kopiuj numer
      </button>
    </p>
  );
}
