/**
 * Remembers that a document is being signed and sent. If the session ends in that moment, the doctor is told after
 * signing in again whether it went out. Kept in this tab only (sessionStorage); holds no personal data.
 */
import { isSessionEnding } from "../../utils/sessionEvents";

const KEY = "cm7_signing";
const NAMES = { ezla: "e-ZLA", referral: "e-skierowanie", prescription: "e-recepta" };

const read = () => {
  try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch { return null; }
};
const forget = () => {
  try { sessionStorage.removeItem(KEY); } catch { /* storage not available */ }
};

/** Wraps a send: the note is removed as soon as any answer other than "session ended" arrives. */
export async function whileSigning(service, visitId, send) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ service, visitId: String(visitId), at: Date.now() })); } catch { /* storage not available */ }
  try {
    const result = await send();
    if (!isSessionEnding()) forget();
    return result;
  } catch (error) {
    if (!isSessionEnding() && error?.response?.status !== 401) forget();
    throw error;
  }
}

/** The interrupted signature of this visit, once; null when there is none. */
export function takeInterrupted(visitId) {
  const note = read();
  if (!note || note.visitId !== String(visitId) || isSessionEnding()) return null;
  forget();
  return note;
}

/** What to tell the doctor, from the visit's documents as they are now. */
export function interruptedMessage(note, documents) {
  const name = NAMES[note.service] || "dokument";
  const sent = (documents || []).filter((d) => d.service === note.service && ["submitted", "issued"].includes(d.status) && !d.payload?.sandboxOnly && Date.parse(d.createdAt) >= note.at - 5000);
  if (!sent.length) {
    return { sent: false, text: `Sesja skończyła się w trakcie podpisu. Na tej wizycie nie ma wysłanego dokumentu (${name}) – nie został wysłany. Formularz jest zapisany: otwórz go i podpisz ponownie.` };
  }
  const numbers = sent.map((d) => [d.payload?.refs?.ezlaSeries, d.payload?.refs?.ezlaNumber].filter(Boolean).join(" ")).filter(Boolean).join(", ");
  return { sent: true, text: `Sesja skończyła się w trakcie podpisu, ale dokument (${name}${numbers ? ` ${numbers}` : ""}) został wysłany. Nie wystawiaj go ponownie – znajdziesz go na liście dokumentów wizyty.` };
}
