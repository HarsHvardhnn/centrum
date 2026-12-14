/**
 * Dose units a doctor can choose for a drug. The first group comes from the drug dictionary (the pack unit, the
 * inner pack and the other units listed for the drug): P1 accepts those in structured dosing. The second group
 * are everyday words for the drug's form, for prescriptions paid in full.
 */

const key = (unit) => String(unit || "").toLowerCase().replace(/[\s.]/g, "");

const formUnits = (drug) => {
  const form = String(drug?.form || "").toLowerCase();
  // Inhalers are counted in the dictionary's "dawek".
  if (/inhal/.test(form) && !/nebul/.test(form)) return [];
  if (/krople/.test(form)) return ["kropli"];
  if (/aerozol|spray/.test(form)) return ["dawka"];
  if (/maść|krem|żel|pasta|pianka|emulsja na skórę|płyn na skórę/.test(form)) return ["aplikacja"];
  if (/wstrzykiwacz/.test(form)) return ["wstrzyknięcie"];
  if (/plast/.test(form)) return ["plaster"];
  if (/czopk/.test(form)) return ["czop."];
  return [];
};

/** The inner pack as a unit: "wkładów" and "wkł." are the same thing. */
const innerPack = (drug) => {
  const type = String(drug?.packageType || "").trim();
  if (!type || /^(op\.?|opak.*|but.*|poj\.?|tuba|blist.*|wstrzykiwacz.*)$/i.test(type)) return "";
  return /^wkład/i.test(type) ? "wkł." : type;
};

export function doseUnitOptions(drug) {
  const listed = [
    String(drug?.packageVolumeUnit || "").trim(),
    innerPack(drug),
    ...(drug?.alternativeUnits || []).map((row) => row.unit),
  ].filter((unit) => unit && !/^(op\.?|opak.*)$/i.test(unit));
  const seen = new Set();
  return [...listed, ...formUnits(drug)].filter((unit) => !seen.has(key(unit)) && seen.add(key(unit)));
}

const isInsulin = (drug) => /insulin/i.test(`${drug?.activeSubstance || ""} ${drug?.name || ""}`);

export function defaultDoseUnit(drug) {
  const options = doseUnitOptions(drug);
  const find = (wanted) => options.find((unit) => key(unit) === key(wanted));
  if (isInsulin(drug) && find("j.m.")) return find("j.m.");
  // Single-use containers are counted in pieces, not in the millilitres or milligrams inside.
  const inner = innerPack(drug);
  if (inner && /^(amp|fiol|amp\.-strzyk|sasz|wstrz)/i.test(inner) && !/wstrzykiwacz/i.test(inner)) return find(inner);
  const byForm = formUnits(drug)[0];
  if (byForm) return find(byForm);
  return options[0] || "tabl.";
}

const plural = (amount, one, few, many) => {
  const n = Number(String(amount).replace(",", "."));
  if (!Number.isInteger(n)) return few;
  if (n === 1) return one;
  return n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? few : many;
};

/** The unit as written after "po {dawka}" on the prescription. */
export function doseWords(unit, amount) {
  const clean = String(unit || "").trim();
  const k = key(clean);
  if (k === "dawka" || k === "dawek") return plural(amount, "dawce", "dawki", "dawek");
  if (k === "kropli") return plural(amount, "kropli", "krople", "kropli");
  if (k === "aplikacja") return plural(amount, "aplikacji", "aplikacje", "aplikacji");
  if (k === "wstrzyknięcie") return plural(amount, "wstrzyknięciu", "wstrzyknięcia", "wstrzyknięć");
  if (k === "plaster") return plural(amount, "plastrze", "plastry", "plastrów");
  if (/^toreb(ek|ka|ki|ce)$/.test(k)) return plural(amount, "torebce", "torebki", "torebek");
  if (/^saszet(ek|ka|ki|ce)$/.test(k)) return plural(amount, "saszetce", "saszetki", "saszetek");
  if (/^(tabl|kaps|szt|amp|czop|sasz|fiol|wkł)$/.test(k)) return `${k}.`;
  return clean;
}

/** Label in the unit list. */
export const unitLabel = (unit) => ({ dawek: "dawka (inh.)", dawka: "dawka", kropli: "kropla", "j.m.": "j.m. (jednostki)" })[unit] || unit;
