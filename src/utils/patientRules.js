/** Rules about a patient's address and PESEL, shared by the patient card and the e-health forms. */

/** Mask for a Polish postcode: digits only, with the dash after the second one. */
export function formatPostcode(value) {
  const digits = String(value || "").replace(/\D/g, "").slice(0, 5);
  return digits.length > 2 ? `${digits.slice(0, 2)}-${digits.slice(2)}` : digits;
}

/** Longest values the address fields accept (P1 / ZUS address lines are short). */
export const ADDRESS_LIMITS = { street: 100, house: 10, city: 60 };

export const isPoland = (country) => /^(polska|pl|poland)?$/i.test(String(country || "").trim());

export function postcodeProblem(value, country) {
  if (!isPoland(country)) return "";
  return /^\d{2}-\d{3}$/.test(String(value || "").trim()) ? "" : "Kod pocztowy ma mieć postać 00-000.";
}

/** "Rynek 5/2" → street, house and flat; a street without a number keeps an empty house number. */
export function splitStreet(street) {
  const text = String(street || "").trim();
  const match = text.match(/^(.*\D)\s+(\d+[A-Za-z]?)(?:\s*\/\s*(\d+[A-Za-z]?))?$/);
  return match ? { street: match[1].trim(), houseNumber: match[2], unitId: match[3] || "" } : { street: text, houseNumber: "", unitId: "" };
}

/** The sex written in a PESEL (second-to-last digit: even = woman), or "" without a valid PESEL. */
export function genderFromPesel(pesel) {
  const digits = String(pesel || "").replace(/\D/g, "");
  if (digits.length !== 11) return "";
  return Number(digits[9]) % 2 === 0 ? "Kobieta" : "Mężczyzna";
}

/** The sex to show: the PESEL's, with a note when the patient card says otherwise. */
export function shownGender(patient) {
  const raw = patient?.gender || patient?.sex || "";
  const card = /^(male|m|mężczyzna)$/i.test(raw) ? "Mężczyzna" : /^(female|f|k|kobieta)$/i.test(raw) ? "Kobieta" : raw;
  const fromPesel = genderFromPesel(patient?.govtId || patient?.pesel || patient?.PESEL);
  if (!fromPesel) return card || "—";
  return card && card !== fromPesel ? `${fromPesel} (w kartotece: ${card} – popraw)` : fromPesel;
}
