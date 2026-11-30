import React, { useEffect } from "react";

export const emptyNurseOrder = { mode: "", doctorName: "", pwz: "", notPotent: false };

/** What is missing before a nurse can sign a prescription, or "". The server checks the same. */
export function nurseOrderProblem(order) {
  if (!order.mode) return "Wybierz tryb: samodzielna ordynacja albo kontynuacja zlecenia lekarza.";
  if (order.mode !== "continuation") return "";
  if (order.doctorName.trim().length < 5) return "Wpisz imię i nazwisko lekarza, którego zlecenie jest kontynuowane.";
  if (!/^\d{7}$/.test(order.pwz)) return "Wpisz numer PWZ lekarza zlecającego (7 cyfr).";
  if (!order.notPotent) return "Potwierdź, że leki nie zawierają substancji bardzo silnie działających.";
  return "";
}

export const nursePayload = (order) => ({
  nurseMode: order.mode,
  ...(order.mode === "continuation"
    ? { orderingDoctor: { name: order.doctorName.trim(), pwz: order.pwz }, notPotentConfirmed: order.notPotent }
    : {}),
});

/** Shown to a nurse or midwife at the top of the e-prescription: how the medicine is ordered. */
export default function NurseOrderFields({ profile, value, onChange }) {
  useEffect(() => {
    if (!value.mode && profile) {
      const mode = profile.independent ? "independent" : profile.continuation ? "continuation" : "";
      if (mode) onChange({ ...value, mode });
    }
  }, [profile?.independent, profile?.continuation]);

  const set = (patch) => onChange({ ...value, ...patch });
  const option = (mode, label, allowed, why) => (
    <label className={`flex items-center gap-2 ${allowed ? "text-slate-800" : "text-slate-400"}`} title={allowed ? "" : why}>
      <input type="radio" name="nurse-mode" checked={value.mode === mode} disabled={!allowed} onChange={() => set({ mode })} />
      {label}
    </label>
  );

  return (
    <section className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/60 p-3 text-xs">
      <p className="font-bold text-slate-900">Recepta {profile.midwife ? "położnej" : "pielęgniarki"} *</p>
      {option("independent", "Samodzielna ordynacja – tylko leki z wykazu", profile.independent, "Wymaga studiów II stopnia lub specjalizacji i kursu")}
      {option("continuation", "Kontynuacja leczenia zleconego przez lekarza", profile.continuation, "Wymaga co najmniej studiów I stopnia i kursu")}
      {!profile.independent && !profile.continuation && <p className="font-semibold text-rose-700">To konto nie ma uprawnień do wystawiania recept.</p>}
      {value.mode === "continuation" && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="block sm:col-span-2">Lekarz zlecający (imię i nazwisko) *
            <input value={value.doctorName} onChange={(e) => set({ doctorName: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2" />
          </label>
          <label className="block">PWZ lekarza *
            <input value={value.pwz} inputMode="numeric" onChange={(e) => set({ pwz: e.target.value.replace(/\D/g, "").slice(0, 7) })} className="mt-1 w-full rounded-lg border border-slate-300 p-2" />
          </label>
          <label className="flex items-start gap-2 sm:col-span-3">
            <input type="checkbox" className="mt-0.5" checked={value.notPotent} onChange={(e) => set({ notPotent: e.target.checked })} />
            Potwierdzam, że przepisywane leki nie zawierają substancji bardzo silnie działających.
          </label>
        </div>
      )}
    </section>
  );
}
