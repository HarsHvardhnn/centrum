/** Checks of patient data typed into "Popraw dane", shown under each field while typing. */
const weighted = (digits, weights) => weights.reduce((sum, weight, i) => sum + weight * Number(digits[i]), 0);

export function validPesel(value) {
  const d = String(value || "");
  return /^\d{11}$/.test(d) && (10 - (weighted(d, [1, 3, 7, 9, 1, 3, 7, 9, 1, 3]) % 10)) % 10 === Number(d[10]);
}

export function validNip(value) {
  const d = String(value || "").replace(/[\s-]/g, "");
  if (!/^\d{10}$/.test(d)) return false;
  const sum = weighted(d, [6, 5, 7, 2, 3, 4, 5, 6, 7]) % 11;
  return sum !== 10 && sum === Number(d[9]);
}

/** The date of birth written in a PESEL, or "". */
export function birthFromPesel(pesel) {
  const d = String(pesel || "").replace(/\D/g, "");
  if (d.length !== 11) return "";
  const month = Number(d.slice(2, 4));
  const year = [1900, 2000, 2100, 2200, 1800][Math.floor(month / 20)] + Number(d.slice(0, 2));
  return `${year}-${String(month % 20).padStart(2, "0")}-${d.slice(4, 6)}`;
}

export const nameProblem = (value) => {
  const text = String(value || "").trim();
  if (!text) return "Pole wymagane.";
  return /^[\p{L}][\p{L}\p{M} '’.-]*$/u.test(text) ? "" : "Dozwolone są litery, spacja, łącznik i apostrof.";
};

export const peselProblem = (value) => {
  const text = String(value || "").trim();
  // A foreigner may have no PESEL.
  if (!text) return "";
  if (!/^\d{11}$/.test(text)) return "PESEL ma 11 cyfr.";
  return validPesel(text) ? "" : "Nieprawidłowy PESEL (zła suma kontrolna).";
};

/**
 * A number typed next to a chosen country code: exactly nine digits for +48. An empty code means
 * "another country": the number then starts with "+" and its own code.
 */
export const phonePartsProblem = (code, number) => {
  const text = String(number || "").replace(/[\s()-]/g, "");
  if (!text) return "";
  if (code === "+48") return /^\d{9}$/.test(text) ? "" : "Numer polski (+48) ma dokładnie 9 cyfr.";
  if (!code) return /^\+\d{7,15}$/.test(text) ? "" : "Wpisz „+”, numer kierunkowy kraju i numer.";
  return /^\d{6,15}$/.test(text) ? "" : "Numer telefonu ma od 6 do 15 cyfr.";
};

export const emailProblem = (value) => {
  const text = String(value || "").trim();
  return !text || /^[^\s@<>",;]+@[^\s@<>",;]+\.[A-Za-z]{2,}$/.test(text) ? "" : "Nieprawidłowy adres e-mail.";
};
