import { icdRoot } from "./visitIcd";
import { validNip, validPesel } from "../../utils/contactRules";
import {
  JUSTIFICATION_MISSING, OLD_RELATIONSHIPS, RELATIONSHIPS, addDays, careBirthProblem, justificationNeeded, hospitalProblem, periodProblem, polishDay, relationshipProblem, startProblem,
} from "./ezlaRules";

export const emptyForm = {
  institution: "ZUS",
  postalCode: "",
  city: "",
  street: "",
  houseNumber: "",
  apartment: "",
  stayAbroad: false,
  stayCountry: "",
  homeAddress: null,
  isCare: false,
  relationship: "",
  familyName: "",
  familyBirth: "",
  payers: [],
  selectedPayerIds: [],
  doNotSend: false,
  startDate: "",
  endDate: "",
  hospitalStart: "",
  hospitalEnd: "",
  isHospital: false,
  zoz: false,
  suggestion: "2",
  icd10: "",
  icdName: "",
  letters: [],
  reasonInPast: "",
  psychiatristConfirmed: false,
};

export function malePatient(patient) {
  const gender = String(patient?.gender || patient?.sex || "").toUpperCase();
  if (gender.startsWith("M")) return true;
  if (gender.startsWith("K") || gender.startsWith("F")) return false;
  const pesel = String(patient?.pesel || "").replace(/\D/g, "");
  if (pesel.length !== 11) return false;
  return Number(pesel[9]) % 2 === 1;
}

export function parseAddress(patient) {
  const raw = String(patient?.street || patient?.address || "").trim();
  const postal = String(patient?.postalCode || patient?.pinCode || patient?.zipCode || "").match(/\d{2}-\d{3}/)?.[0] || String(patient?.address || "").match(/\d{2}-\d{3}/)?.[0] || "";
  // House and flat number saved on the patient record win over guessing them from the street line.
  const savedHouse = String(patient?.houseNumber || "").trim();
  if (savedHouse) {
    return {
      postalCode: postal,
      city: String(patient?.city || "").trim(),
      street: raw.split(",")[0].replace(/^ul\.?\s*/i, "").replace(new RegExp(`\\s+${savedHouse.replace(/[^0-9A-Za-z]/g, "")}$`), "").trim(),
      houseNumber: savedHouse,
      apartment: String(patient?.apartmentNumber || "").trim(),
    };
  }
  const city = String(patient?.city || "").trim() || raw.split(",").map((p) => p.trim()).find((p) => p && !/\d/.test(p) && !/^ul/i.test(p)) || "";
  const streetPart = raw.split(",")[0].replace(/\d{2}-\d{3}/, "").trim();
  const house = streetPart.match(/(\d+[A-Za-z]?)(?:\s*\/\s*(\d+[A-Za-z]?))?$/) || [];
  const street = streetPart.replace(/(\d+[A-Za-z]?)(?:\s*\/\s*(\d+[A-Za-z]?))?$/, "").replace(/^ul\.?\s*/i, "").trim();
  return { postalCode: postal, city, street, houseNumber: house[1] || "", apartment: house[2] || "" };
}

export const payersAllowed = (institution) => institution === "ZUS" || institution === "INNE_W_POLSCE";

export const payerRow = (p, i) => ({
  id: `${p.type || "1"}-${p.identifier || p.id || i}`,
  name: p.label || p.name || `Płatnik ${p.identifier || p.id || i + 1}`,
  identifier: p.identifier || p.id,
  type: String(p.type || "1"),
  company: p.company || "",
  person: p.person || "",
  hasPue: p.hasPue !== false,
});

export const selectedPayers = (form) => form.payers.filter((p) => form.selectedPayerIds.includes(p.id));

/** What is wrong with a payer's identifier, or "". The server checks the same. */
export function payerProblem(payer) {
  if (payer.type === "1" && !validNip(payer.identifier)) return `NIP płatnika „${payer.company || payer.name}” jest nieprawidłowy (zła suma kontrolna).`;
  if (payer.type === "2" && !validPesel(payer.identifier)) return `PESEL płatnika „${payer.company || payer.name}” jest nieprawidłowy (zła suma kontrolna).`;
  return "";
}

/** The form filled from an earlier certificate ("Powiel"): never its series, number or end date. */
export function formFromPayload(payload, fallback) {
  const p = payload || {};
  const payers = Array.isArray(p.payers) ? p.payers.map(payerRow) : [];
  const relationship = OLD_RELATIONSHIPS[p.relationship] || p.relationship || "";
  return {
    ...fallback,
    institution: p.institution || "ZUS",
    postalCode: p.postalCode || fallback.postalCode,
    city: p.city || fallback.city,
    street: p.street || fallback.street,
    houseNumber: p.houseNumber || fallback.houseNumber,
    apartment: p.apartment ?? fallback.apartment,
    stayAbroad: Boolean(p.stayAbroad),
    stayCountry: p.stayCountry || "",
    isCare: Boolean(p.familyMemberCode),
    relationship: RELATIONSHIPS.some((r) => r.label === relationship) ? relationship : "",
    familyName: p.familyName || "",
    familyBirth: String(p.familyMemberDate || "").slice(0, 10),
    payers,
    selectedPayerIds: payers.map((row) => row.id),
    doNotSend: Boolean(p.doNotSend),
    zoz: Boolean(p.zoz),
    suggestion: p.suggestion === "1" ? "1" : "2",
    icd10: icdRoot(p.icd10 || p.diseaseStatisticalNumber || ""),
    icdName: p.icdName || "",
    letters: [p.disease1, p.disease2, p.disease3, p.disease4].filter(Boolean),
  };
}

/** The first day of a continuation: the day after the previous leave when that is allowed, otherwise the day of examination. */
export function continuationStart(previousEnd, examDate, cancelled) {
  const next = previousEnd && !cancelled ? addDays(String(previousEnd).slice(0, 10), 1) : "";
  return next && next >= examDate && next <= addDays(examDate, 1) ? next : examDate;
}

/**
 * Suggestions for the letter codes, never ticked automatically (the doctor decides):
 * A – the same disease (first three characters) as a certificate that ended at most 60 days before, after a break;
 * D – tuberculosis (A15–A19).
 */
export function letterHints({ icd, from, cards, letters }) {
  const root = icdRoot(icd);
  if (!root) return [];
  const hints = [];
  if (!letters.includes("A") && from) {
    const gap = (end) => Math.round((Date.parse(`${from}T12:00:00Z`) - Date.parse(`${end}T12:00:00Z`)) / 86400000) - 1;
    const previous = (cards || [])
      .filter((c) => !c.cancelled && c.icd === root && c.to && gap(c.to) >= 1 && gap(c.to) <= 60)
      .sort((a, b) => String(b.to).localeCompare(String(a.to)))[0];
    if (previous) {
      const number = [previous.series, previous.number].filter(Boolean).join(" ");
      hints.push({ letter: "A", text: `Zaznaczyć A? Ta sama choroba co w e-ZLA ${number || "bez numeru"} do ${polishDay(previous.to)}, przerwa ${gap(previous.to) === 1 ? "1 dzień" : `${gap(previous.to)} dni`}.` });
    }
  }
  if (!letters.includes("D") && /^A1[5-9]$/.test(root)) hints.push({ letter: "D", text: `Zaznaczyć D? ${root} to gruźlica.` });
  return hints;
}

/** Field → message, in the order the fields appear on the screen. */
export function validate(form, { patient, examDate, today, psychiatrist }) {
  const errors = {};
  const add = (field, message) => { if (message && !errors[field]) errors[field] = message; };
  const root = icdRoot(form.icd10);

  if (String(patient?.pesel || "").replace(/\D/g, "").length !== 11) {
    add("patient", "Nie można wystawić e-ZLA pacjentowi bez numeru PESEL. Czekamy na odpowiedź Medfile, czy ZUS przyjmuje paszport lub kartę pobytu.");
  }
  if (form.stayAbroad) {
    if (!form.stayCountry) add("stayCountry", "Wybierz państwo pobytu w czasie choroby.");
    if (!form.postalCode.trim() || form.postalCode.trim().length > 9) add("postalCode", "Wpisz zagraniczny kod pocztowy (do 9 znaków).");
  } else if (!/^\d{2}-\d{3}$/.test(form.postalCode)) {
    add("postalCode", "Kod pocztowy pobytu musi mieć postać 00-000.");
  }
  if (!form.city.trim()) add("city", "Wpisz miejscowość pobytu.");
  if (!form.street.trim()) add("street", "Wpisz ulicę pobytu.");
  if (!form.houseNumber.trim()) add("houseNumber", "Wpisz numer domu.");
  if (payersAllowed(form.institution)) {
    if (!selectedPayers(form).length) add("payers", "Wybierz płatnika składek.");
    add("payers", selectedPayers(form).map(payerProblem).find(Boolean));
  }
  if (form.isCare) {
    add("relationship", relationshipProblem(form.relationship));
    add("familyBirth", careBirthProblem({ relationship: form.relationship, birth: form.familyBirth, from: form.startDate, today }));
  }
  const period = periodProblem({ from: form.startDate, to: form.endDate });
  if (period) add(form.startDate && form.endDate ? "endDate" : "startDate", period);
  const start = startProblem({
    from: form.startDate, icd: root, examDate,
    psychiatrist, psychiatristConfirmed: form.psychiatristConfirmed,
  });
  if (start) add(/Potwierdź/.test(start) ? "psychiatrist" : "startDate", start);
  if (justificationNeeded(form.startDate, today) && !String(form.reasonInPast || "").trim()) add("reasonInPast", JUSTIFICATION_MISSING);
  if (form.isHospital) add("hospital", hospitalProblem({ from: form.startDate, to: form.endDate, hospitalFrom: form.hospitalStart, hospitalTo: form.hospitalEnd }));
  if (!/^[A-Z][0-9]{2}$/.test(root)) add("icd10", "Wybierz kod ICD-10. Do ZUS trafia człon główny, bez części po kropce.");
  if (form.letters.includes("B") && malePatient(patient)) add("letters", "Kod B dotyczy ciąży i nie może być zaznaczony u mężczyzny.");
  return errors;
}
