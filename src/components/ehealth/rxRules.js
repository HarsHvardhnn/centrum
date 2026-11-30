/**
 * Rules of an e-prescription item, shown while the doctor fills it in (the server checks the same: keep
 * ehealth/rxRules.js of the back end in step). From the client's list of 30.11.2026 and Medfile's guide on
 * structured dosing.
 */

const number = (value) => {
  const text = String(value ?? "").trim().replace(",", ".");
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
};

export const MAX_DAYS = 120;
export const MAX_DAYS_ANNUAL = 360;
export const MAX_DAYS_RPW = 90;

export const maxDays = (annual, category) => (category === "Rpw" ? MAX_DAYS_RPW : annual ? MAX_DAYS_ANNUAL : MAX_DAYS);

const unitKey = (unit) => String(unit || "").toLowerCase().replace(/[\s.]/g, "");

/** How much of the dose unit one box holds, or 0 when the dictionary cannot say. */
export function unitsPerBox(drug, doseUnit) {
  const wanted = unitKey(doseUnit);
  const alternative = (drug?.alternativeUnits || []).find((row) => unitKey(row.unit) === wanted);
  if (alternative) return Number(alternative.perBox) || 0;
  const volume = Number(drug?.packageVolume) || 0;
  const count = Number(drug?.packageCount) || 1;
  if (!volume) return 0;
  if (unitKey(drug.packageVolumeUnit) === wanted) return volume * count;
  // Whole inner packs: one vial, one ampoule, one pen.
  if (drug.packageType && unitKey(drug.packageType) === wanted) return count;
  return 0;
}

/**
 * The period that goes with "ile razy": "3 x dziennie" is 3 times in 24 h, "co 8 h" once in 8 h. Items saved
 * earlier carry "3 times, every 8 h" for three times a day, which would read as nine.
 */
export function periodOf(item) {
  const hours = Number(item.periodHours) || 24;
  return hours < 24 && number(item.frequency) * hours === 24 ? 24 : hours;
}

/** Days the prescribed boxes last with this dosing, or null when it cannot be computed. */
export function supplyDays(item) {
  const dose = number(item.doseQuantity);
  const times = number(item.frequency);
  const boxes = number(item.quantity);
  const perBox = unitsPerBox(item.drug, item.doseUnit);
  if (!(dose > 0) || !(times > 0) || !(boxes > 0) || !perBox) return null;
  const perDay = (dose * times * 24) / periodOf(item);
  return Math.floor((perBox * boxes) / perDay + 1e-9);
}

/**
 * "" or what is wrong when the boxes do not fit the length of the treatment. Boxes cannot be split, so up to one
 * box more is normal. An annual prescription may not hold more than 360 days of the medicine (P1 rule
 * REG.WER.20672), so there it may also fall short by less than a box when one more would pass that limit.
 */
export function quantityProblem(item) {
  const days = number(item.durationDays);
  const lasts = supplyDays(item);
  if (lasts === null || !(days > 0)) return "";
  const oneBox = Math.max(supplyDays({ ...item, quantity: 1 }) || 0, 1);
  const words = `Ilość nie pasuje do czasu kuracji: ${item.quantity} op. wystarczy na ${lasts} dni, a kuracja trwa ${days} dni.`;
  if (item.annual && lasts > MAX_DAYS_ANNUAL) return `Za dużo opakowań: recepta roczna obejmuje najwyżej ${MAX_DAYS_ANNUAL} dni stosowania leku (te wystarczą na ${lasts} dni).`;
  if (lasts < days) return item.annual && lasts + oneBox > MAX_DAYS_ANNUAL ? "" : words;
  return lasts >= days + oneBox && Number(item.quantity) > 1 ? words : "";
}

/** Problems that stop an item from being signed. `category` is Rp, Rpw, Rpz, OTC or "recipe". */
export function itemProblems(item, category) {
  const problems = [];
  const reimbursed = Boolean(item.payment) && item.payment !== "100%";
  const structured = reimbursed || item.annual === true;
  const given = (value) => String(value ?? "").trim() !== "";
  if (given(item.doseQuantity) && !(number(item.doseQuantity) > 0)) problems.push("Dawka musi być liczbą większą od zera (np. 1 albo 0,5).");
  if (given(item.durationDays)) {
    const days = number(item.durationDays);
    if (!Number.isInteger(days) || days < 1) problems.push("Czas kuracji to liczba całkowita od 1 dnia.");
    else if (days > maxDays(item.annual, category)) {
      problems.push(category === "Rpw" ? `Kuracja Rpw może trwać najwyżej ${MAX_DAYS_RPW} dni.`
        : item.annual ? `Recepta roczna obejmuje najwyżej ${MAX_DAYS_ANNUAL} dni kuracji.`
          : `Kuracja dłuższa niż ${MAX_DAYS} dni wymaga recepty rocznej.`);
    }
  }
  if (item.annual) {
    if (category === "Rpw") problems.push("Recepta Rpw nie może być roczna.");
    else if (item.drug?.antibiotic) problems.push("Antybiotyku nie można przepisać na receptę roczną.");
    else if (item.drug?.vaccine) problems.push("Szczepionki nie można przepisać na receptę roczną.");
    // P1 rule REG.WER.13895.
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" });
    if (item.realizationFrom && item.realizationFrom > today) problems.push("Recepty rocznej nie można odroczyć – „Data realizacji od” to dzień wystawienia.");
  }
  const levels = item.drug?.paymentLevels;
  if (category !== "recipe" && Array.isArray(levels) && levels.length && item.payment && !levels.includes(item.payment) && !(item.payment === "B" && levels.length > 1)) {
    problems.push(levels.length === 1 ? "Ten lek nie jest refundowany – wybierz odpłatność 100%." : "Ta odpłatność nie występuje na liście refundacyjnej dla tego leku.");
  }
  // P1 checks the dose unit and the quantity against dosing on refunded and annual prescriptions.
  if (structured && category !== "recipe") {
    if (given(item.doseUnit) && item.drug?.packageVolume && !unitsPerBox(item.drug, item.doseUnit)) {
      problems.push(`Na recepcie refundowanej i rocznej podaj dawkę w jednostce z opakowania (np. ${item.drug.packageVolumeUnit}).`);
    }
    const mismatch = quantityProblem(item);
    if (mismatch) problems.push(mismatch);
  }
  return problems;
}

const PIECES = ["tabl", "kaps", "amp", "fiol", "amp-strzyk", "czop", "sasz", "draż", "pastyl"];

/** "" or a note about a dose that is unusually high for pieces: more than 12 a day. */
export function doseWarning(item) {
  const dose = number(item.doseQuantity);
  const times = number(item.frequency) || 1;
  const unit = String(item.doseUnit || "").toLowerCase().replace(/\.+$/, "").replace(/\s/g, "");
  if (!PIECES.some((piece) => unit.startsWith(piece))) return "";
  const perDay = (dose * times * 24) / periodOf(item);
  return perDay > 12 ? `Nietypowo duża dawka: ${String(perDay).replace(".", ",")} ${item.doseUnit} na dobę – sprawdź.` : "";
}

/** Full years on today's date, from a PESEL; null without a valid one. */
export function ageAndSex(pesel, today = new Date()) {
  const d = String(pesel || "").replace(/\D/g, "");
  if (d.length !== 11) return null;
  const month = Number(d.slice(2, 4));
  const year = [1900, 2000, 2100, 2200, 1800][Math.floor(month / 20)] + Number(d.slice(0, 2));
  const born = new Date(Date.UTC(year, (month % 20) - 1, Number(d.slice(4, 6))));
  let age = today.getUTCFullYear() - born.getUTCFullYear();
  if (today.getUTCMonth() < born.getUTCMonth() || (today.getUTCMonth() === born.getUTCMonth() && today.getUTCDate() < born.getUTCDate())) age -= 1;
  return { age, female: Number(d[9]) % 2 === 0 };
}

/** "" or why this additional entitlement cannot apply to the patient. */
export function entitlementProblem(entitlement, pesel, today) {
  const who = ageAndSex(pesel, today);
  if (!entitlement || !who) return "";
  if (entitlement === "S" && who.age < 65) return "Uprawnienie S przysługuje od 65. roku życia.";
  if (["DZ", "DN"].includes(entitlement) && who.age >= 18) return `Uprawnienie ${entitlement} przysługuje tylko przed 18. rokiem życia.`;
  if (["C", "CN"].includes(entitlement) && !who.female) return `Uprawnienie ${entitlement} (ciąża) dotyczy tylko kobiet.`;
  return "";
}
