/** Checks of the patient card (registration and editing), shown under each field while typing. */
import { birthFromPesel, emailProblem, nameProblem, peselProblem, phonePartsProblem } from "./contactRules";
import { isPoland, postcodeProblem } from "./patientRules";

const filled = (value) => Boolean(String(value || "").trim());

export const optionalName = (value) => (filled(value) ? nameProblem(value) : "");

/** 11 digits, checksum and a date of birth that exists. */
export function cardPeselProblem(value) {
  const problem = peselProblem(value);
  if (problem || !filled(value)) return problem;
  const day = birthFromPesel(value);
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day) ? "" : "PESEL zawiera nieistniejącą datę urodzenia.";
}

export const cardPostcodeProblem = (value, country) => (filled(value) ? postcodeProblem(value, country) : "");

/** Date of birth and sex written in a correct PESEL, or null. */
export function factsFromPesel(pesel) {
  if (!filled(pesel) || cardPeselProblem(pesel)) return null;
  return { dateOfBirth: birthFromPesel(pesel), sex: Number(String(pesel)[9]) % 2 === 0 ? "Female" : "Male" };
}

/** Every checked field of one step: [step, label, value used to see whether it changed, problem]. */
function fields(form) {
  const international = Boolean(form.isInternationalPatient);
  const rows = [
    [0, "Imię i nazwisko", form.fullName, optionalName(form.fullName)],
    [0, "Adres e-mail", form.email, emailProblem(form.email)],
    [0, "Numer telefonu", `${form.phoneCode || ""}|${form.mobileNumber || ""}`, phonePartsProblem(form.phoneCode || "+48", form.mobileNumber)],
    [0, "PESEL", form.govtId, international ? "" : cardPeselProblem(form.govtId)],
    [2, "Kod pocztowy", form.pinCode, cardPostcodeProblem(form.pinCode, form.country)],
    [4, "Imię opiekuna", form.guardianFirstName, optionalName(form.guardianFirstName)],
    [4, "Nazwisko opiekuna", form.guardianLastName, optionalName(form.guardianLastName)],
    [4, "PESEL opiekuna", form.guardianPesel, form.guardianNoPesel ? "" : cardPeselProblem(form.guardianPesel)],
    [4, "Telefon opiekuna", `${form.guardianPhoneCode || ""}|${form.guardianPhone || ""}`, phonePartsProblem(form.guardianPhoneCode || "+48", form.guardianPhone)],
    [4, "E-mail opiekuna", form.guardianEmail, emailProblem(form.guardianEmail)],
    [4, "Kod pocztowy opiekuna", form.guardianZipCode, cardPostcodeProblem(form.guardianZipCode, form.country)],
  ];
  (form.authorizedPersons || []).forEach((person, index) => {
    const who = `osoby upoważnionej ${index + 1}`;
    rows.push(
      [5, `Imię ${who}`, person.firstName, optionalName(person.firstName)],
      [5, `Nazwisko ${who}`, person.lastName, optionalName(person.lastName)],
      [5, `PESEL ${who}`, person.pesel, person.noPesel ? "" : cardPeselProblem(person.pesel)],
      [5, `Telefon ${who}`, `${person.phoneCode || ""}|${person.phone || ""}`, phonePartsProblem(person.phoneCode || "+48", person.phone)],
      [5, `Kod pocztowy ${who}`, person.zipCode, cardPostcodeProblem(person.zipCode, form.country)],
    );
  });
  return rows;
}

/**
 * What stops this step from being saved. In an existing record (`original`) only values changed now are blocked,
 * so that old data does not lock the whole card; their problems are still shown under the fields.
 */
export function patientStepProblems(form, step, original = null) {
  const before = new Map(original ? fields(original).map((row) => [row[1], String(row[2] || "")]) : []);
  return fields(form)
    .filter((row) => row[0] === step && row[3] && !(original && before.get(row[1]) === String(row[2] || "")))
    .map((row) => `${row[1]}: ${row[3]}`);
}
