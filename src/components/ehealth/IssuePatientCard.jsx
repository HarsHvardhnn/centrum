import { mapPatientPhoneToFormFields } from "../../utils/mapPatientToEditForm";
import { formatPhoneWithCode } from "../../utils/phoneUtils";
import { PHONE_COUNTRY_CODES } from "../../constants/phoneCountryCodes";
import React, { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import patientService from "../../helpers/patientHelper";
import { ADDRESS_LIMITS, formatPostcode, isPoland, postcodeProblem, splitStreet } from "../../utils/patientRules";
import { birthFromPesel, emailProblem, nameProblem, peselProblem, phonePartsProblem } from "../../utils/contactRules";

/** The stored phone, or "" when it is empty, only a country code, or the technical "no phone" placeholder. */
export function cleanPhone(raw) {
  const text = String(raw ?? "").trim();
  if (!text || /_no_phone_/i.test(text) || text.replace(/\D/g, "").length < 6) return "";
  return text;
}

export function normalizePatient(patient) {
  const street = String(patient?.street || "").trim();
  const city = String(patient?.city || "").trim();
  const postalCode = String(patient?.postalCode || "").trim();
  const legacy = String(patient?.address || "").trim();
  const resolvedStreet = street || (!city && !postalCode ? legacy : street);
  // The house and flat number are kept apart, also when they were typed into the street line.
  const savedHouse = String(patient?.houseNumber || "").trim();
  const split = splitStreet(resolvedStreet);
  const houseNumber = savedHouse || split.houseNumber;
  const unitId = String(patient?.unitId ?? patient?.apartmentNumber ?? "").trim() || (savedHouse ? "" : split.unitId);
  const streetOnly = split.houseNumber && (!savedHouse || split.houseNumber === savedHouse) ? split.street : resolvedStreet;
  const line = [streetOnly, [houseNumber, unitId].filter(Boolean).join("/")].filter(Boolean).join(" ");
  return {
    ...(patient || {}),
    phone: cleanPhone(patient?.phone),
    street: streetOnly,
    houseNumber,
    unitId,
    city,
    postalCode,
    address: [line, postalCode, city].filter(Boolean).join(", "),
  };
}

/**
 * Patient data of an unsent form that is opened again: what the doctor corrected "only in this document" stays,
 * everything else is read again from the patient's current record (a deleted phone or a new address is not brought back).
 */
export function restoreDetails(saved, base, patient) {
  const current = normalizePatient(patient);
  if (!saved || !base) return current;
  const out = { ...current };
  for (const key of Object.keys(saved)) {
    if (JSON.stringify(saved[key]) !== JSON.stringify(base[key])) out[key] = saved[key];
  }
  return out;
}

export function patientForDocument(patient) {
  const parts = String(patient?.name || "").trim().split(/\s+/).filter(Boolean);
  return {
    given: parts[0] || "",
    family: parts.slice(1).join(" "),
    pesel: String(patient?.pesel || "").replace(/\D/g, ""),
    birthDate: String(patient?.birthDate || "").slice(0, 10),
    street: patient?.street || "",
    houseNumber: patient?.houseNumber || "",
    unitId: patient?.unitId || "",
    postalCode: patient?.postalCode || "",
    city: patient?.city || "",
    phone: cleanPhone(patient?.phone),
    email: patient?.email || "",
  };
}

/** The stored number split into country code and the rest; an unlisted country keeps the whole number. */
function splitPhone(raw, code) {
  const text = String(raw || "").replace(/[\s()-]/g, "");
  if (!text) return { phoneCode: "+48", number: "" };
  if (/^\d{9}$/.test(text)) return { phoneCode: code || "+48", number: text };
  if (text.startsWith("+") && !PHONE_COUNTRY_CODES.some((row) => text.startsWith(row.code))) return { phoneCode: "", number: text };
  const parts = mapPatientPhoneToFormFields(text, code);
  return { phoneCode: parts.phoneCode, number: parts.mobileNumber };
}

const joinPhone = (form) => {
  const number = String(form.phone || "").replace(/[\s()-]/g, "");
  return number ? `${form.phoneCode}${number}` : "";
};

const polishDay = (iso) => String(iso || "").replace(/^(\d{4})-(\d{2})-(\d{2}).*$/, "$3.$2.$1");

/** What is wrong with each field of the dialog; empty object when all is well. */
function dialogProblems(form, country) {
  const found = {
    first: nameProblem(form.first),
    last: nameProblem(form.last),
    pesel: peselProblem(form.pesel),
    phone: phonePartsProblem(form.phoneCode, form.phone),
    email: emailProblem(form.email),
    postalCode: form.postalCode ? postcodeProblem(form.postalCode, country) : "",
    houseNumber: isPoland(country) && /^\d{2}-\d{3}$/.test(String(form.houseNumber || "").trim()) ? "To kod pocztowy, a nie numer domu." : "",
  };
  return Object.fromEntries(Object.entries(found).filter(([, problem]) => problem));
}

/** "" or a warning when the sex written in the number differs from the sex in the patient file. */
function sexWarning(pesel, patient) {
  const digits = String(pesel || "").replace(/\D/g, "");
  const filed = String(patient?.sex || patient?.gender || "").trim().toUpperCase();
  if (digits.length !== 11 || !/^[MKF]/.test(filed)) return "";
  const female = Number(digits[9]) % 2 === 0;
  return female === !filed.startsWith("M") ? "" : `Płeć z numeru PESEL (${female ? "kobieta" : "mężczyzna"}) nie zgadza się z płcią w kartotece pacjenta – sprawdź numer.`;
}

export default function IssuePatientCard({ patient, patientId, onChange, onSavedToRecord, sendsCode = true, documentOnly = false, peselOnlyWithRecord = false, family = false }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const card = normalizePatient(patient);
  const address = card.address || "Brak adresu";

  const apply = async (form, mode) => {
    const pesel = String(form.pesel || "").replace(/\D/g, "");
    // A foreigner may have no PESEL: P1 then takes the identity document from the patient's record.
    const wrong = Object.values(dialogProblems(form, card.country))[0];
    if (wrong) {
      toast.error(wrong);
      return;
    }
    if (!form.postalCode.trim() || !form.city.trim()) {
      toast.error("Miejscowość, numer domu i kod pocztowy są wymagane (ulica jest opcjonalna).");
      return;
    }
    if (isPoland(card.country) && !form.houseNumber.trim() && !splitStreet(form.street).houseNumber) {
      toast.error("Wpisz numer domu.");
      return;
    }
    const wrongPostcode = postcodeProblem(form.postalCode, card.country);
    if (wrongPostcode) {
      toast.error(wrongPostcode);
      return;
    }
    const next = normalizePatient({
      ...card,
      name: `${form.first} ${form.last}`.trim(),
      pesel,
      birthDate: form.birthDate,
      street: form.street.trim(),
      houseNumber: form.houseNumber.trim(),
      unitId: form.unitId.trim(),
      apartmentNumber: form.unitId.trim(),
      postalCode: form.postalCode.trim(),
      city: form.city.trim(),
      phone: joinPhone(form),
      phoneCode: form.phoneCode || "+48",
      email: form.email.trim(),
    });
    try {
      setBusy(true);
      if (mode === "record") {
        await patientService.updatePatient(patientId, {
          fullName: next.name,
          ...(pesel ? { govtId: pesel } : {}),
          ...(form.birthDate ? { dateOfBirth: form.birthDate } : {}),
          address: next.street,
          houseNumber: next.houseNumber,
          apartmentNumber: next.unitId,
          pinCode: next.postalCode,
          city: next.city,
          phone: next.phone,
          ...(next.phone && form.phoneCode ? { phoneCode: form.phoneCode, mobileNumber: form.phone.replace(/\D/g, "") } : {}),
          email: next.email,
        });
        onSavedToRecord?.(next);
        toast.success("Dane zapisane w karcie pacjenta.");
      } else {
        toast.success(family ? "Dane członka rodziny wpisane." : "Dane użyte tylko na tym dokumencie.");
      }
      onChange?.(next);
      setOpen(false);
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || "Nie udało się zapisać danych pacjenta.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="border border-slate-200 rounded-xl p-4 bg-white">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{family ? "Dane członka rodziny" : "Dane pacjenta na dokumencie"}</div>
          <dl className="mt-1 grid grid-cols-[5.25rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
            <dt className="text-slate-500">Pacjent</dt>
            <dd className="font-bold text-sm text-slate-900 break-words" title={card.name || ""}>{card.name || "—"}</dd>
            <dt className="text-slate-500">PESEL</dt>
            <dd className="text-slate-800 whitespace-nowrap">{card.pesel || "—"}</dd>
            <dt className="text-slate-500">Data urodzenia</dt>
            <dd className="text-slate-800 whitespace-nowrap">{polishDay(card.birthDate || birthFromPesel(card.pesel)) || "—"}</dd>
            <dt className="text-slate-500">Adres</dt>
            <dd className="text-slate-800 break-words whitespace-pre-wrap">{address}</dd>
            <dt className="text-slate-500">Telefon</dt>
            <dd className="text-slate-800 whitespace-nowrap">{card.phone ? formatPhoneWithCode(card.phone, card.phoneCode, "brak") : "brak"}</dd>
            <dt className="text-slate-500">E-mail</dt>
            <dd className="text-slate-800 break-all" title={card.email || ""}>{card.email || "brak"}</dd>
          </dl>
          {sexWarning(card.pesel, card) && <p role="alert" className="mt-1 rounded-lg border border-amber-300 bg-amber-50 p-1.5 text-[11px] text-amber-900">{sexWarning(card.pesel, card)}</p>}
          {family && <p className="mt-1 text-[11px] text-amber-800">Przy recepcie pro familiae SMS z kodem nie jest wysyłany – wydrukuj informację dla pacjenta lub przekaż kod.</p>}
          {!family && !card.phone && !card.email && sendsCode && <p className="mt-1 text-[11px] text-amber-800">Brak telefonu i e-maila pacjenta – uzupełnij je w kartotece, aby wysłać kod.</p>}
        </div>
        <button type="button" onClick={() => setOpen(true)} className="shrink-0 text-xs font-semibold text-[#0D5C46]">
          {family ? "Wpisz dane" : "Popraw dane"}
        </button>
      </div>
      {open && <PatientEditDialog patient={card} busy={busy} canSaveRecord={Boolean(patientId) && !documentOnly} peselOnlyWithRecord={peselOnlyWithRecord} family={family} onClose={() => !busy && setOpen(false)} onApply={apply} />}
    </section>
  );
}

function PatientEditDialog({ patient, busy, canSaveRecord, peselOnlyWithRecord, family, onClose, onApply }) {
  const parts = String(patient?.name || "").trim().split(/\s+/).filter(Boolean);
  const [form, setForm] = useState({
    first: parts[0] || "",
    last: parts.slice(1).join(" "),
    pesel: patient?.pesel || "",
    birthDate: String(patient?.birthDate || birthFromPesel(patient?.pesel) || "").slice(0, 10),
    street: patient?.street || "",
    houseNumber: patient?.houseNumber || "",
    unitId: patient?.unitId || "",
    postalCode: patient?.postalCode || "",
    city: patient?.city || "",
    phone: splitPhone(patient?.phone, patient?.phoneCode).number,
    phoneCode: splitPhone(patient?.phone, patient?.phoneCode).phoneCode,
    email: patient?.email || "",
  });
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  // A complete PESEL also gives the date of birth.
  const setPesel = (event) => {
    const pesel = event.target.value.replace(/\D/g, "").slice(0, 11);
    setForm((prev) => ({ ...prev, pesel, ...(!peselProblem(pesel) && pesel ? { birthDate: birthFromPesel(pesel) } : {}) }));
  };
  const problems = dialogProblems(form, patient?.country);
  const invalid = Object.keys(problems).length > 0;
  const peselChanged = form.pesel !== String(patient?.pesel || "").replace(/\D/g, "");
  // Employers and ZUS data belong to the number: on a sick note it changes only together with the record.
  const documentBlocked = peselOnlyWithRecord && peselChanged;
  const mismatch = sexWarning(form.pesel, patient);

  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/60 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-semibold text-slate-900">{family ? "Dane członka rodziny" : "Popraw dane pacjenta"}</h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Zamknij"><X size={16} /></button>
        </div>
        {!family && <p className="text-xs text-slate-500 break-words">Zapis w karcie pacjenta zmienia dane na stałe. Druga opcja poprawia tylko ten dokument.</p>}
        <div className="grid grid-cols-2 gap-2">
          <Field label="Imię" value={form.first} onChange={set("first")} error={problems.first} />
          <Field label="Nazwisko" value={form.last} onChange={set("last")} error={problems.last} />
          <Field label="PESEL" value={form.pesel} onChange={setPesel} error={problems.pesel} />
          <label className="text-xs block">Data urodzenia{form.pesel && !problems.pesel ? " (z numeru PESEL)" : ""}
            <input type="date" value={form.birthDate} disabled={Boolean(form.pesel) && !problems.pesel} title={form.pesel ? "Data urodzenia wynika z numeru PESEL" : ""} onChange={set("birthDate")} className="mt-1 w-full p-2 border rounded-lg disabled:bg-slate-100 disabled:text-slate-900 disabled:opacity-100" />
          </label>
          <div className="col-span-2 grid grid-cols-4 gap-2">
            <label className="col-span-2 text-xs block">Ulica (jeśli jest)
              <input value={form.street} onChange={set("street")} maxLength={ADDRESS_LIMITS.street} className="mt-1 w-full p-2 border rounded-lg" />
            </label>
            <Field label="Nr domu *" value={form.houseNumber} onChange={set("houseNumber")} maxLength={ADDRESS_LIMITS.house} error={problems.houseNumber} />
            <Field label="Nr lokalu" value={form.unitId} onChange={set("unitId")} maxLength={ADDRESS_LIMITS.house} />
          </div>
          <label className="text-xs block">Kod pocztowy *
            <input value={form.postalCode} inputMode="numeric" placeholder="00-000" maxLength={isPoland(patient?.country) ? 6 : 10} onChange={(e) => setForm((prev) => ({ ...prev, postalCode: isPoland(patient?.country) ? formatPostcode(e.target.value) : e.target.value }))} className="mt-1 w-full p-2 border rounded-lg" />
            {form.postalCode && postcodeProblem(form.postalCode, patient?.country) ? <span className="mt-1 block text-rose-700">{postcodeProblem(form.postalCode, patient?.country)}</span> : null}
          </label>
          <Field label="Miejscowość *" value={form.city} onChange={set("city")} maxLength={ADDRESS_LIMITS.city} />
          <div className="text-xs">Telefon
            <div className="mt-1 flex">
              <select aria-label="Numer kierunkowy kraju" value={form.phoneCode} onChange={(e) => setForm((prev) => ({ ...prev, phoneCode: e.target.value }))} className="w-24 shrink-0 rounded-l-lg border border-r-0 bg-slate-50 p-2">
                {PHONE_COUNTRY_CODES.map((row) => <option key={row.code} value={row.code}>{row.flag} {row.code}</option>)}
                <option value="">inny</option>
              </select>
              <input aria-label="Telefon" type="tel" value={form.phone} onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value.replace(form.phoneCode ? /\D/g : /[^\d+]/g, "").slice(0, form.phoneCode === "+48" ? 9 : 16) }))} className={`w-full min-w-0 rounded-r-lg border p-2 ${problems.phone ? "border-rose-400" : ""}`} />
            </div>
            {problems.phone ? <span className="mt-1 block text-rose-700">{problems.phone}</span> : null}
          </div>
          <Field label="E-mail" value={form.email} onChange={set("email")} error={problems.email} />
        </div>
        {peselChanged && !family && <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">{peselOnlyWithRecord ? "Zmieniasz PESEL. Można to zrobić tylko przez „Zapisz w karcie pacjenta” – płatnicy i dane z ZUS zostaną wtedy pobrane dla nowego numeru." : "Zmieniasz PESEL. Zalecamy zapis w karcie pacjenta; płatnicy i dane z ZUS zostaną pobrane ponownie dla nowego numeru."}</p>}
        {mismatch && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">{mismatch}</p>}
        {family ? (
          <button type="button" disabled={busy || invalid} onClick={() => onApply(form, "document")} className="w-full py-2.5 rounded-xl bg-[#0D5C46] text-white text-sm font-semibold disabled:opacity-50">Zatwierdź</button>
        ) : (
        <div className="grid sm:grid-cols-2 gap-2">
          <button type="button" disabled={busy || invalid || documentBlocked} title={documentBlocked ? "PESEL można zmienić tylko przez zapis w karcie pacjenta" : ""} onClick={() => onApply(form, "document")} className="py-2.5 rounded-xl border border-slate-300 text-sm font-semibold disabled:opacity-50">
            Tylko w tym dokumencie
          </button>
          <button type="button" disabled={busy || invalid || !canSaveRecord} onClick={() => onApply(form, "record")} className="py-2.5 rounded-xl bg-[#0D5C46] text-white text-sm font-semibold disabled:opacity-50">
            {busy ? "Zapisuję…" : "Zapisz w karcie pacjenta"}
          </button>
        </div>
        )}
      </div>
    </div>
  );
}

function Field({ label, value, onChange, error = "", maxLength }) {
  return (
    <label className="text-xs block">{label}
      <input value={value} onChange={onChange} maxLength={maxLength} className={`mt-1 w-full p-2 border rounded-lg ${error ? "border-rose-400" : ""}`} />
      {error ? <span className="mt-1 block text-rose-700">{error}</span> : null}
    </label>
  );
}
