import React from "react";
import { formatDateTime } from "./ezlaFormat";

/** Tells the doctor the form was put back, with a way to start again. */
export default function DraftNotice({ at, onStartOver }) {
  if (!at) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-200 bg-sky-50 px-5 py-2 text-xs text-sky-900">
      <span>Przywrócono niewysłany formularz zapisany {formatDateTime(at)}. Sprawdź dane przed podpisem.</span>
      <button type="button" onClick={onStartOver} className="rounded-lg border border-sky-700 px-2.5 py-1 font-semibold text-sky-800">Zacznij od nowa</button>
    </div>
  );
}
