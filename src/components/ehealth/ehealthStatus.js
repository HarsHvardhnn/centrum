export const STATUS_LABELS = {
  draft: "Sprawdzone (nie wysłane do P1)",
  needs_signature: "Wymaga podpisu",
  submitted: "Wysłane",
  issued: "Wystawione",
  failed: "Błąd",
  retry: "Ponów",
  cancelled: "Anulowane",
  confirmed: "Potwierdzone",
  not_confirmed: "Niepotwierdzone",
  not_checked: "Nie sprawdzono",
  unavailable: "Niedostępne",
  needs_recheck: "Wymaga ponownego sprawdzenia",
};

/** e-Referral wording is the same on every screen (client list ER-34 / ER-38). */
const SERVICE_STATUS_LABELS = {
  // The visit card and Historia e-Zdrowie say the same about a prescription.
  prescription: { submitted: "Wystawiona w P1", issued: "Wystawiona w P1", cancelled: "Anulowana w P1" },
  referral: { submitted: "Wystawione w P1", issued: "Wystawione w P1", cancelled: "Anulowane w P1", failed: "Nieudane – nie wysłano" },
  ezla: { submitted: "Wysłane do ZUS", issued: "Wysłane do ZUS", failed: "Nieudane – nie wysłano", draft: "Sprawdzone (nie wysłane do ZUS)" },
};

export function statusLabel(row) {
  return SERVICE_STATUS_LABELS[row?.service]?.[row.status] || STATUS_LABELS[row?.status] || row?.status || "";
}

export const SERVICE_LABELS = {
  prescription: "e-Recepta",
  referral: "e-Skierowanie",
  ezla: "e-ZLA",
  eligibility: "eWUŚ",
  drugs: "Baza leków",
};

export const ERROR_CODE_LABELS = {
  VALIDATION: "Dane formularza",
  UNAVAILABLE: "Usługa niedostępna",
  AUTH: "Brak uprawnień / certyfikatu",
  REJECTED: "Odrzucone przez dostawcę",
  DUPLICATE: "Duplikat",
  UNKNOWN: "Błąd",
};

export function statusTone(status) {
  if (["issued", "confirmed", "submitted"].includes(status)) return "green";
  if (["failed", "not_confirmed", "cancelled"].includes(status)) return "red";
  if (["needs_signature", "needs_recheck", "unavailable", "retry"].includes(status)) {
    return "amber";
  }
  return "grey";
}

export function statusClass(status) {
  const tone = statusTone(status);
  const map = {
    green: "bg-green-100 text-green-800",
    red: "bg-red-100 text-red-800",
    amber: "bg-amber-100 text-amber-800",
    grey: "bg-gray-100 text-gray-700",
  };
  return map[tone];
}

export function canRetry(doc) {
  // only the doctor who issued it (the server refuses anyone else, an administrator included)
  if (doc?.printOnly || doc?.ownedByMe === false) return false;
  // an eWUŚ check is simply run again from the visit
  if (doc?.service === "eligibility") return false;
  // refused for what is in it: sending the same data again fails again, so it is corrected and issued anew
  if (["REJECTED", "VALIDATION", "VALIDATION_ERROR"].includes(doc?.error?.code)) return false;
  return doc?.status === "failed" || doc?.status === "retry";
}

export function canCancel(doc) {
  // Reception and nurses see another person's sick note only to print it.
  if (!doc?.id || doc.service === "eligibility" || doc.printOnly || doc.ownedByMe === false) return false;
  // An e-prescription or e-referral can be cancelled only if P1 accepted it.
  if (doc.service === "prescription" || doc.service === "referral") return doc.status === "submitted" || doc.status === "issued";
  // A sick note that was only checked, or never reached ZUS, has nothing to cancel there.
  return (doc.status === "submitted" || doc.status === "issued") && !doc.payload?.sandboxOnly;
}

export function canPrint(doc) {
  if (!doc?.id || doc.service === "eligibility") return false;
  // The official ZUS form exists once the sick note was sent; a cancelled one is previewed with its stamp.
  if (doc.service === "ezla") return ["submitted", "issued", "cancelled"].includes(doc.status) && !doc.payload?.sandboxOnly;
  if (doc.service !== "prescription" && doc.service !== "referral") return true;
  // Only Medfile's official printout exists, and only once P1 accepted the document and gave its access code.
  const accepted = doc.status === "submitted" || doc.status === "issued" || (doc.service === "referral" && doc.status === "cancelled");
  return accepted && !doc.payload?.sandboxOnly && Boolean(accessCodeOf(doc));
}

// Medfile returns the patient PIN glued to the PESEL (4 + 11 digits). Patients and pharmacies use only the 4-digit PIN.
export function accessCodeOf(doc) {
  const raw = String(doc?.accessCode || doc?.payload?.accessCode || doc?.payload?.refs?.accessCode || "");
  const m = raw.match(/^(\d{4})\d{11}$/);
  return m ? m[1] : raw;
}

/** A check-only attempt: verified, never sent to P1 or ZUS. */
export const isAttempt = (row) => row?.status === "draft" || Boolean(row?.payload?.sandboxOnly);
