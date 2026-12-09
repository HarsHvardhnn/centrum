/**
 * The legal rules of a sick note (e-ZLA), applied on the screen as the doctor types.
 * The server applies the same rules again (centrum-be/ehealth/ezlaRules.js) – keep both in step.
 * Dates are plain YYYY-MM-DD strings in Polish clinic time.
 */
export const RELATIONSHIPS = [
  { label: "Dziecko do lat 14", code: "1", ageOk: (age) => age < 14 },
  { label: "Dziecko powyżej 14 lat", code: "1", ageOk: (age) => age >= 14 },
  { label: "Dziecko niepełnosprawne do 18 lat", code: "1", ageOk: (age) => age < 18 },
  { label: "Małżonek", code: "2", ageOk: (age) => age >= 18 },
  { label: "Rodzic dziecka", code: "2", ageOk: (age) => age >= 18 },
  { label: "Rodzic, ojczym, macocha lub teść", code: "2", ageOk: (age) => age >= 18 },
  { label: "Dziadkowie, wnuki lub rodzeństwo", code: "2" },
  { label: "Inna osoba", code: "3" },
];

/** Names used on certificates saved before the list followed the ZUS codes. */
export const OLD_RELATIONSHIPS = { "Rodzic (ojciec/matka)": "Rodzic, ojczym, macocha lub teść", "Inny chory członek rodziny": "Inna osoba" };

export const todayWarsaw = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" });

export function addDays(iso, days) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const polishDay = (iso) => String(iso || "").replace(/^(\d{4})-(\d{2})-(\d{2}).*$/, "$3.$2.$1");

export function ageOn(birth, on) {
  const years = Number(on.slice(0, 4)) - Number(birth.slice(0, 4));
  return on.slice(5) < birth.slice(5) ? years - 1 : years;
}

export function periodProblem({ from, to }) {
  if (!from || !to) return "Wpisz datę „Od” i „Do”.";
  if (to < from) return "Data „Do” nie może być wcześniejsza niż „Od”.";
  return "";
}

export function startProblem({ from, icd, examDate, psychiatrist, psychiatristConfirmed }) {
  if (!from) return "";
  if (from > addDays(examDate, 1)) return "Zwolnienie może zaczynać się najpóźniej dzień po badaniu.";
  const psychiatric = String(icd || "").toUpperCase().startsWith("F");
  const farBack = from < addDays(examDate, -3);
  if (!psychiatric) {
    if (farBack) return "Bez rozpoznania psychiatrycznego (F) zwolnienie może zaczynać się najwyżej 3 dni przed dniem badania.";
    return "";
  }
  if (farBack && psychiatrist === false) return "Dłużej niż 3 dni wstecz od dnia wystawienia może wystawić tylko lekarz psychiatra.";
  if (farBack && psychiatrist !== true && psychiatristConfirmed !== true) {
    return "Dłużej niż 3 dni wstecz od dnia wystawienia może wystawić tylko lekarz psychiatra. Potwierdź, że jesteś lekarzem psychiatrą.";
  }
  return "";
}

/** ZUS asks why a leave starts more than 3 days back, whatever the diagnosis (its validation code 142). */
export function justificationNeeded(from, today) {
  return Boolean(from) && from < addDays(today, -3);
}
/**
 * A leave that starts more than 3 days back and still runs within the last 3 days is split by ZUS into two
 * certificates (the back-dated part and the rest), each with its own number.
 */
export function willBeSplit({ from, to, today }) {
  return justificationNeeded(from, today) && Boolean(to) && to >= addDays(today, -3);
}

export const JUSTIFICATION_MISSING = "Zwolnienie zaczyna się więcej niż 3 dni wstecz od dnia wystawienia – wpisz uzasadnienie (wymaga tego ZUS).";

export function hospitalProblem({ from, to, hospitalFrom, hospitalTo }) {
  if (!hospitalFrom || !hospitalTo) return "Pobyt w szpitalu: wpisz obie daty albo odznacz pobyt.";
  if (hospitalTo < hospitalFrom) return "Data końca pobytu nie może być wcześniejsza niż data początku.";
  if (hospitalFrom < from || hospitalTo > to) return "Pobyt w szpitalu musi mieścić się w okresie zwolnienia.";
  return "";
}

export function relationshipProblem(relationship) {
  return RELATIONSHIPS.some((r) => r.label === relationship) ? "" : "Wybierz pokrewieństwo.";
}

export function careBirthProblem({ relationship, birth, from, today }) {
  if (!birth) return "Wpisz datę urodzenia osoby, nad którą sprawowana jest opieka.";
  if (birth > today) return "Data urodzenia nie może być z przyszłości.";
  const known = RELATIONSHIPS.find((r) => r.label === relationship);
  if (known?.ageOk && from) {
    const age = ageOn(birth, from);
    if (!known.ageOk(age)) return `Wiek ${/^Dziecko/.test(known.label) ? "dziecka" : "tej osoby"} (${age} lat) nie pasuje do pozycji „${known.label}”.`;
  }
  return "";
}

/**
 * The relationship after a person was chosen. ZUS lists name and birth date only, so a child is suggested from
 * the age; a choice that already fits the age stays, one that cannot fit it is replaced.
 */
export function relationshipFor(current, birth, from) {
  if (!birth) return current;
  const age = ageOn(birth, from || todayWarsaw());
  const known = RELATIONSHIPS.find((r) => r.label === current);
  const suggested = age < 14 ? "Dziecko do lat 14" : age < 18 ? "Dziecko powyżej 14 lat" : "";
  if (!known) return suggested;
  return known.ageOk && !known.ageOk(age) ? suggested : current;
}

/** True for a certificate that ZUS or CM7Med reports as cancelled. */
export const isCancelledLeave = (status) => /anul|uniewa|cancel/i.test(String(status || ""));
