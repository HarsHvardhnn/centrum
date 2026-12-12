import appConfirm from "./appConfirm";
import PatientSms from "./PatientSms";
import { useUser } from "../../context/userContext";
import useEhealthDraft from "../../hooks/useEhealthDraft";
import DraftNotice from "./DraftNotice";
import ClearFormButton from "./ClearFormButton";
import useNurseProfile from "../../hooks/useNurseProfile";
import useEhealthRuntime from "../../hooks/useEhealthRuntime";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import VisitImport from "./VisitImport";
import { postcodeProblem, splitStreet } from "../../utils/patientRules";
import ehealthHelper, { unwrapEhealthError } from "../../helpers/ehealthHelper";
import appointmentHelper from "../../helpers/appointmentHelper";
import { accessCodeOf, canCancel, canPrint } from "./ehealthStatus";
import P1SignDialog from "./P1SignDialog";
import CancelDocumentDialog from "./CancelDocumentDialog";
import IssueSummaryBar from "./IssueSummaryBar";
import { getIssueCellId } from "./issueCell";
import ReferralHistoryModal from "./ReferralHistoryModal";
import IssuePatientCard, { normalizePatient, patientForDocument, restoreDetails } from "./IssuePatientCard";
import { ANATOMICAL_SITES, PURPOSE_HINTS, REFERRAL_TYPES, RESORT_HINTS } from "./eReferralCatalog";
import { isChildCell, useResortCodes } from "./resortCodes";
import { birthFromPesel } from "../../utils/contactRules";
import IcdMulti, { uniqueExtra } from "./IcdMulti";
import { formatCoded, visitDiagnosisRows } from "./visitIcd";

const inputClass = "w-full h-9 px-3 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900";
const missingClass = "!border-rose-500 !bg-rose-50";

function parseCoded(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(\S+)\s+[-—–]\s+(.+)$/i);
  if (match) return { code: match[1].trim(), name: match[2].trim() };
  if (/^[0-9A-Z][0-9A-Z.*]*$/i.test(text)) return { code: text, name: "" };
  return { code: "", name: "" };
}

/** Form values from a saved referral ("Powiel"). Never the code, number or NFZ data. */
function fromPayload(payload = {}) {
  const type = payload.type === "02.10REH" ? "rehabilitation" : payload.clientReferralType || "specialist_clinic";
  // Referrals saved before the two text fields were separated kept the descriptive diagnosis in previousTests.
  const separated = payload.clinicalNotes !== undefined;
  const procedures = (Array.isArray(payload.procedures) && payload.procedures.length ? payload.procedures : [payload])
    .filter((row) => row.icd9Code)
    .map((row) => formatCoded(row.icd9Code, row.icd9Display));
  return {
    referralType: type,
    priority: payload.cito || payload.priorityCode === "UR" ? "urgent" : "normal",
    target: payload.performerCode && payload.performer ? `${payload.performerCode} - ${payload.performer}` : "",
    primaryIcd10: payload.icd10Code ? formatCoded(payload.icd10Code, payload.icd10Display) : "",
    extraIcd10: Array.isArray(payload.icd10Extra) ? payload.icd10Extra.map((row) => ({ code: row.icd10Code, name: row.icd10Display })) : [],
    site: payload.anatomicalSite || (payload.bodySite === "L" ? "left" : payload.bodySite === "R" ? "right" : ""),
    procedures: procedures.length ? procedures : [""],
    clinicalNotes: (separated ? payload.clinicalNotes : payload.previousTests) || "",
    previousTests: separated ? payload.previousTests || "" : "",
    justification: payload.purpose || "",
  };
}

const newKey = () => (window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

const EReferralIssueModal = ({
  open,
  onClose: closeWindow,
  visitId,
  patientId,
  patient,
  diagnoses = [],
  visitProcedures = [],
  initialPayload,
  onDocumentsChanged,
  onPatientSaved,
}) => {
  const [details, setDetails] = useState(() => normalizePatient(patient));
  const [form, setForm] = useState(() => fromPayload(initialPayload || {}));
  const { referralType, priority, target: targetSearch, primaryIcd10, extraIcd10, site, procedures, clinicalNotes, previousTests, justification } = form;
  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  const { checkOnly } = useEhealthRuntime();
  const [hasNfz, setHasNfz] = useState(false);
  const [isNfzFunded, setIsNfzFunded] = useState(false);
  const [targetOpen, setTargetOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [procHits, setProcHits] = useState([]);
  const [procIndex, setProcIndex] = useState(-1);
  const [procQuery, setProcQuery] = useState("");
  // Answers arrive out of order: only the one for the latest keystroke is shown.
  const latestSearch = useRef(0);
  const [errors, setErrors] = useState([]);
  // An answer of P1 (or no connection) is not a list of missing fields: its own box, technical details folded.
  const [notice, setNotice] = useState(null);
  const [missing, setMissing] = useState({});
  const [checked, setChecked] = useState("");
  const [signOpen, setSignOpen] = useState(false);
  const [result, setResult] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [checking, setChecking] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const { rows: resortRows, versionDate, error: resortError } = useResortCodes();
  // Dictionary versions are for the administrator (P1 settings); doctors only see the list.
  const isAdminUser = useUser()?.user?.role === "admin";
  const visitIcd = useMemo(() => visitDiagnosisRows(diagnoses), [diagnoses]);
  const visitIcd9 = useMemo(() => visitDiagnosisRows(visitProcedures), [visitProcedures]);

  // The unsent referral is kept on the server; a copy made on purpose ("Powiel") is not overwritten by it.
  const baseDetails = useMemo(() => normalizePatient(patient), [patient]);
  const draft = useEhealthDraft({
    service: "referral",
    visitId,
    enabled: Boolean(open) && !initialPayload && !result,
    dirty: Boolean(targetSearch || primaryIcd10 || justification.trim() || clinicalNotes.trim() || previousTests.trim() || procedures.some((value) => value.trim())),
    data: { form, details, base: baseDetails },
    restore: (saved) => {
      if (saved.form) setForm(saved.form);
      if (saved.details) setDetails(restoreDetails(saved.details, saved.base, patient));
    },
  });
  const onClose = () => {
    // Closing keeps the unsent form: it is there again when the window is opened on this visit.
    draft.keep();
    closeWindow?.();
  };
  const startOver = () => {
    draft.discard();
    setForm(fromPayload({}));
    setDetails(normalizePatient(patient));
    setErrors([]);
    setNotice(null);
    setMissing({});
    setChecked("");
  };

  // The red P1 box describes the form as it was checked: after any change to the form it no longer applies.
  useEffect(() => {
    setNotice(null);
  }, [form]);

  // Corrected patient data: the old "Uzupełnij" messages no longer apply; the next check lists what is left.
  useEffect(() => {
    setErrors([]);
    setNotice(null);
    setMissing({});
  }, [details]);

  // A nurse or midwife refers only for the diagnostic tests on the ministry's list.
  const nurseProfile = useNurseProfile();
  const nurse = Boolean(nurseProfile?.nurse);
  const mayOrder = (code) => !nurse || (nurseProfile.testCodes || []).includes(code);
  useEffect(() => {
    if (nurse && referralType !== "diagnostic_exam") set({ referralType: "diagnostic_exam", target: "" });
  }, [nurse, referralType]);
  const [visitGroups, setVisitGroups] = useState([]);
  useEffect(() => {
    let alive = true;
    Promise.all(visitIcd9.filter((row) => row.code).map((row) => appointmentHelper.searchIcd9(row.code).then((hits) => (hits.find((h) => h.code === row.code)?.group ? row.code : "")).catch(() => "")))
      .then((codes) => alive && setVisitGroups(codes.filter(Boolean)));
    return () => { alive = false; };
  }, [visitIcd9]);

  // Every time the form is opened it starts empty (or from the referral being copied), never from the previous entry.
  useEffect(() => {
    if (!open) return;
    setForm(fromPayload(initialPayload || {}));
    setIsNfzFunded(false);
    setTargetOpen(false);
    setShowAll(false);
    setProcHits([]);
    setProcIndex(-1);
    setErrors([]);
    setMissing({});
    setChecked("");
    setSignOpen(false);
    setResult(null);
    setHistoryOpen(false);
    setCancelTarget(null);
    ehealthHelper.runtime().then((res) => setHasNfz(Boolean(res?.data?.hasNfz))).catch(() => setHasNfz(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Any change after a check makes it out of date, and starts a new send request.
  const snapshot = JSON.stringify([form, isNfzFunded, patientForDocument(details)]);
  const checkedOk = checked === snapshot;
  const changedSinceCheck = Boolean(checked) && !checkedOk;
  const sendKey = useRef({ snapshot: "", key: "" });
  const idempotencyKey = () => {
    if (sendKey.current.snapshot !== snapshot) sendKey.current = { snapshot, key: newKey() };
    return sendKey.current.key;
  };

  const target = parseCoded(targetSearch);
  const targetRow = resortRows.find((row) => row.code === target.code);
  // Age on the day of issuing, from the date of birth (or the PESEL): decides which codes are listed first.
  const patientIsChild = useMemo(() => {
    const born = String(details?.birthDate || "").slice(0, 10) || birthFromPesel(String(details?.pesel || "").replace(/\D/g, ""));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(born || "")) return null;
    const now = new Date();
    const [y, m, d] = born.split("-").map(Number);
    const age = now.getFullYear() - y - (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d) ? 1 : 0);
    return age < 18;
  }, [details?.birthDate, details?.pesel]);
  const filteredResort = useMemo(() => {
    const fold = (text) => String(text || "").toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/[̀-ͯ]/g, "");
    const q = fold(parseCoded(targetSearch).code && targetSearch.includes(" - ") ? "" : targetSearch.trim());
    const matches = (item) => !item.hidden && (!q || fold(item.full).includes(q) || item.code.includes(q));
    // Not a block: a code meant for the other age group stays selectable, only listed last.
    const split = (rows) => {
      if (patientIsChild === null) return { fitting: rows, otherAge: [] };
      return { fitting: rows.filter((item) => isChildCell(item) === patientIsChild), otherAge: rows.filter((item) => isChildCell(item) !== patientIsChild) };
    };
    return {
      matched: split(resortRows.filter((item) => item.types.includes(referralType) && matches(item))),
      others: split(resortRows.filter((item) => !item.types.includes(referralType) && matches(item))),
    };
  }, [referralType, targetSearch, resortRows, patientIsChild]);

  if (!open) return null;

  const typeLabel = REFERRAL_TYPES.find((row) => row.value === referralType)?.label || "Skierowanie";
  const code = accessCodeOf(result);
  const accepted = Boolean(code) && (result?.status === "submitted" || result?.status === "issued");
  const doctorLine = [patient?.doctorName, patient?.pwz ? `PWZ ${patient.pwz}` : ""].filter(Boolean).join(" · ");
  const phone = details?.phone || patient?.phone;

  const changeType = (next) => {
    set({ referralType: next, target: "" });
    setShowAll(false);
  };

  const searchProcedure = async (index, value) => {
    const mine = (latestSearch.current += 1);
    const next = procedures.slice();
    next[index] = value;
    set({ procedures: next });
    if (value.trim().length < 2) {
      setProcHits([]);
      setProcIndex(-1);
      return;
    }
    setProcIndex(index);
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (latestSearch.current !== mine) return;
    const rows = await appointmentHelper.searchIcd9(value.trim()).catch(() => []);
    if (latestSearch.current !== mine) return;
    setProcHits(Array.isArray(rows) ? rows : []);
    setProcQuery(value.trim());
  };

  const addressProblem = () => {
    if (!details?.postalCode || !details?.city) return "Uzupełnij adres pacjenta (miejscowość, numer domu, kod pocztowy)";
    if (postcodeProblem(details.postalCode, details.country)) return "Popraw kod pocztowy pacjenta (00-000)";
    if (!details.houseNumber && !splitStreet(details.street || "").houseNumber) return "Uzupełnij numer domu pacjenta";
    return "";
  };

  const validate = () => {
    const asterisk = parseCoded(primaryIcd10).code.includes("*");
    const found = {
      target: !target.code || !target.name,
      icd: !parseCoded(primaryIcd10).code || !parseCoded(primaryIcd10).name || asterisk,
      purpose: !justification.trim(),
      address: addressProblem(),
      pesel: !/^\d{11}$/.test(String(details?.pesel || "").replace(/\s/g, "")),
      procedure: !procedures.some((value) => parseCoded(value).code && parseCoded(value).name),
    };
    const next = [];
    if (found.target) next.push("Wybierz komórkę, do której kierujesz pacjenta.");
    if (asterisk) next.push("Kod z gwiazdką (*) nie może być rozpoznaniem głównym – wpisz jako główne kod przyczyny (np. E11.4†), a kod z gwiazdką dodaj jako rozpoznanie dodatkowe.");
    else if (found.icd) next.push("Wybierz rozpoznanie: kliknij „Pobierz z wizyty” albo wyszukaj kod ICD-10.");
    if (found.purpose) next.push("Wpisz cel skierowania.");
    if (found.procedure) next.push("Dodaj co najmniej jedną procedurę ICD-9 (rodzaj badania, konsultacji lub leczenia) – wybierz ją z listy.");
    if (found.pesel) next.push("Brak prawidłowego numeru PESEL pacjenta – bez niego nie można wystawić e-skierowania („Popraw dane”).");
    if (found.address) next.push(`${found.address} – „Popraw dane”.`);
    setMissing(found);
    setNotice(null);
    setErrors(next);
    setChecked(next.length ? "" : snapshot);
    return next.length === 0;
  };

  const startSigning = async () => {
    if (!validate()) return;
    if (targetRow && !targetRow.types.includes(referralType)
      && !(await appConfirm(`Ta komórka nie pasuje do typu „${typeLabel}”. Czy na pewno chcesz kierować tutaj?`))) return;
    setSignOpen(true);
  };

  const buildPayload = () => {
    const icd = parseCoded(primaryIcd10);
    const parsedProcedures = procedures
      .map(parseCoded)
      .filter((row, i, all) => row.code && row.name && all.findIndex((other) => other.code === row.code) === i)
      .map((row) => ({ icd9Code: row.code, icd9Display: row.name }));
    const funded = hasNfz && isNfzFunded;
    const payload = {
      cellId: getIssueCellId() || undefined,
      type: referralType === "rehabilitation" ? "02.10REH" : "02.10",
      title: `${typeLabel}: ${target.name}`,
      purpose: justification.trim(),
      clinicalNotes: clinicalNotes.trim(),
      previousTests: previousTests.trim(),
      icd10Code: icd.code,
      icd10Display: icd.name,
      icd10Extra: uniqueExtra(icd.code, extraIcd10).map((row) => ({ icd10Code: row.code, icd10Display: row.name })),
      bodySite: site === "left" ? "L" : site === "right" ? "R" : "",
      anatomicalSite: site,
      procedures: parsedProcedures,
      icd9Code: parsedProcedures[0]?.icd9Code || "",
      icd9Display: parsedProcedures[0]?.icd9Display || "",
      performerCode: target.code,
      performer: target.name,
      reimbursed: funded ? "Y" : "N",
      cito: priority === "urgent",
      observation: referralType === "rehabilitation" ? justification.trim() : "",
      clientReferralType: referralType,
      doctorName: patient?.doctorName || "",
      patientForDocument: patientForDocument(details),
    };
    return payload;
  };

  /** The form's own checks, then P1's: a refused komórka or code is reported before signing. */
  const checkDocument = async () => {
    if (!validate() || !visitId || !patientId) return;
    const checkedSnapshot = snapshot;
    setChecking(true);
    setChecked("");
    try {
      await ehealthHelper.checkReferral({ visitId, patientId, payload: buildPayload() });
      setChecked(checkedSnapshot);
    } catch (err) {
      const info = unwrapEhealthError(err);
      setErrors([]);
      if (info.offline) {
        setNotice({ title: "Brak połączenia z internetem", text: "Sprawdź sieć i kliknij ponownie „Sprawdź dokument”." });
      } else {
        const rule = /\(reguła ([^)]+)\)\s*$/.exec(info.message || "");
        const text = String(info.message || "").replace(/\s*\(reguła [^)]+\)\s*$/, "").replace(/^(P1:\s*)+/i, "").trim();
        setNotice({ title: "P1 nie przyjęło dokumentu", text, code: info.providerCode || rule?.[1] || info.code, eventId: info.eventId });
      }
    } finally {
      setChecking(false);
    }
  };

  const submit = async () => {
    if (!visitId || !patientId) {
      toast.error("Brak wizyty lub pacjenta — otwórz kartę wizyty");
      return;
    }
    const payload = buildPayload();
    try {
      const res = await ehealthHelper.submitReferral({ visitId, patientId, payload, idempotencyKey: idempotencyKey() });
      if (!res?.success || !res.data) throw new Error(res?.error?.message || "Brak odpowiedzi o dokumencie.");
      if (res.licenseWarning) toast.warning(res.licenseWarning);
      // The server answered: another attempt is a new request.
      sendKey.current = { snapshot: "", key: "" };
      setSignOpen(false);
      if (res.data?.status !== "failed") draft.discard();
      setResult(res.data);
      setHistoryVersion((v) => v + 1);
      onDocumentsChanged?.();
    } catch (err) {
      const info = unwrapEhealthError(err);
      // The signing window shows its own messages (wrong password); everything else goes to the red screen.
      if (/has[łl]o|PIN|certyfikat/i.test(info.message) && !info.offline) throw err;
      if (!info.offline) sendKey.current = { snapshot: "", key: "" };
      setSignOpen(false);
      setResult({
        status: "failed",
        error: { message: info.offline ? "Brak połączenia – skierowanie nie zostało wysłane. Spróbuj ponownie." : info.message, eventId: info.eventId },
        offline: info.offline,
      });
    }
  };

  const duplicate = (row) => {
    setForm(fromPayload(row?.payload || {}));
    setIsNfzFunded(false);
    setChecked("");
    setResult(null);
    setHistoryOpen(false);
    toast.success("Dane skierowania wstawiono do formularza");
  };

  const askCancel = (doc) => setCancelTarget(doc);

  const applyCancelled = (cancelled) => {
    if (result?.id === cancelled.id) setResult(cancelled);
    setHistoryVersion((v) => v + 1);
    onDocumentsChanged?.();
  };

  const title = !result ? "Moduł wystawiania e-skierowania"
    : result.status === "failed" ? "E-skierowanie nie zostało wystawione"
      : result.status === "cancelled" ? "E-skierowanie anulowane"
        : accepted ? "E-skierowanie wystawione"
          : result.status === "draft" ? "E-skierowanie sprawdzone, niewysłane" : "E-skierowanie bez kodu z P1";

  const renderResult = () => {
    if (result.status === "failed") {
      return (
        <div className="space-y-4">
          <div className="border-2 border-rose-200 rounded-2xl p-6 text-center bg-rose-50">
            <p className="text-sm font-bold text-rose-800">{result.offline ? result.error.message : "Nie udało się wysłać e-skierowania do P1."}</p>
            {!result.offline && <p className="mt-2 text-rose-700">{result.error?.message || "P1 nie podało przyczyny."}{/po stronie systemu P1|chwilowo niedostępna|Spróbuj ponownie/i.test(result.error?.message || "") ? "" : " Popraw dane i spróbuj ponownie."}</p>}
            {result.error?.eventId && <p className="mt-3 text-[10px] text-slate-500">Numer zdarzenia: {result.error.eventId}</p>}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-5 py-2.5 border rounded-xl font-bold">Wróć do karty wizyty</button>
            <button type="button" onClick={() => { setResult(null); if (!result.offline) setChecked(""); }} className="px-5 py-2.5 bg-blue-700 text-white rounded-xl font-bold">Popraw skierowanie</button>
          </div>
        </div>
      );
    }
    return (
      <div className="space-y-4">
        <div className={`border-2 rounded-2xl p-6 text-center ${accepted ? "border-blue-300 bg-blue-50" : result.status === "cancelled" ? "border-rose-200 bg-rose-50" : "border-amber-200 bg-amber-50"}`}>
          {accepted && (
            <>
              <p className="text-slate-600">Kod dostępu: <span className="sr-only">{code}</span></p>
              <div className="my-3 font-mono text-4xl font-black text-blue-900">{code}</div>
              <p className="text-slate-700">Pacjent realizuje je kodem i numerem PESEL{details?.pesel ? ` (${details.pesel})` : ""}.</p>
            </>
          )}
          {result.status === "cancelled" && (
            <>
              <p className="text-sm font-bold text-rose-800">To e-skierowanie zostało anulowane w P1.</p>
              {code && <div className="my-2 font-mono text-3xl font-black text-rose-700 line-through">{code}</div>}
              <p className="text-slate-700">{[typeLabel, [result.payload?.performerCode, result.payload?.performer].filter(Boolean).join(" ")].filter(Boolean).join(" · ")}</p>
              <p className="mt-1 text-slate-600">
                Anulowano {result.payload?.cancelledAt ? new Date(result.payload.cancelledAt).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : ""}
                {result.payload?.cancelledByName ? ` · ${result.payload.cancelledByName}` : ""}{result.payload?.cancellationReason ? ` · powód: ${result.payload.cancellationReason}` : ""}
              </p>
              <button type="button" onClick={() => setHistoryOpen(true)} className="mt-3 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700">Historia e-skierowań</button>
              {result.id && <div className="mt-3"><PatientSms documentId={result.id} refreshKey={result.status} cancelNotice emptyLabel="Informacja o anulowaniu: nie wysyłano" className="mx-auto inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700" /></div>}
            </>
          )}
          {!accepted && result.status !== "cancelled" && <p className="text-sm text-amber-900">{result.error?.message || "Kod dostępu pojawi się dopiero po przyjęciu dokumentu przez P1."}</p>}
          {result.error?.eventId && <p className="mt-3 text-[10px] text-slate-500">Numer zdarzenia: {result.error.eventId}</p>}
        </div>
        <div className="mx-auto grid w-full max-w-2xl grid-flow-row items-start justify-center gap-2 sm:auto-cols-fr sm:grid-flow-col">
          {accepted && (
            <>
              <PatientSms block documentId={result.id} refreshKey={result.status} showReason className="h-11 w-full border rounded-xl font-bold inline-flex items-center justify-center gap-1.5" />
            </>
          )}
          {canPrint(result) && (
            <button type="button" onClick={() => ehealthHelper.previewDocument("referral", result.id).catch((err) => toast.error(err.message))} className="h-11 w-full border rounded-xl font-bold">Podgląd / wydruk</button>
          )}
          {canCancel(result) && (
            <button type="button" onClick={() => askCancel(result)} className="h-11 w-full border border-rose-200 text-rose-700 rounded-xl font-bold">Anuluj e-skierowanie</button>
          )}
        </div>
        {accepted && !phone && <p className="text-center text-slate-500">Brak telefonu pacjenta – uzupełnij go przez „Popraw dane”, aby wysłać kod SMS-em.</p>}
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="px-5 py-2.5 bg-slate-900 text-white rounded-xl font-bold">Wróć do karty wizyty</button>
        </div>
      </div>
    );
  };

  const otherAgeLabel = patientIsChild ? "dla dorosłych" : "dla dzieci";
  const targetBlocks = [
    { title: `Pasuje do: ${typeLabel}`, rows: filteredResort.matched.fitting, strong: true },
    { title: `Pasuje do: ${typeLabel} – ${otherAgeLabel}`, rows: filteredResort.matched.otherAge, strong: false, note: otherAgeLabel },
    ...(showAll ? [
      { title: "Pozostałe komórki", rows: filteredResort.others.fitting, strong: false },
      { title: `Pozostałe komórki – ${otherAgeLabel}`, rows: filteredResort.others.otherAge, strong: false, note: otherAgeLabel },
    ] : []),
  ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-5xl w-full max-h-[92dvh] overflow-hidden flex flex-col">
        <div className="bg-gradient-to-r from-[#1d4ed8] via-[#2563eb] to-[#3b82f6] px-6 py-4 text-white flex items-center justify-between">
          <h2 className="text-base font-bold">{title}</h2>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setHistoryOpen(true)} className="px-3 py-1.5 rounded-xl border border-white/40 bg-white/10 text-xs font-semibold">
              Historia e-skierowań
            </button>
            <button type="button" onClick={onClose} className="px-2 py-1 text-lg" aria-label="Zamknij">×</button>
          </div>
        </div>

        <IssueSummaryBar destination="P1" patientName={details?.name || patient?.name} pesel={details?.pesel || patient?.pesel} birthDate={details?.birthDate || patient?.birthDate} doctorName={patient?.doctorName} pwz={patient?.pwz} patientId={patientId} visitId={visitId} issued={Boolean(result?.id)} issuedCellId={result?.payload?.cellId} />
        {!result && <DraftNotice at={draft.restoredAt} onStartOver={startOver} />}

        <div className="p-6 overflow-y-auto text-xs text-slate-700 space-y-4">
          {result ? renderResult() : (
            <>
              {notice && (
                <div role="alert" className="p-3 rounded-xl border border-rose-300 bg-rose-50 text-rose-900">
                  <p className="font-bold">{notice.title}</p>
                  <p className="mt-1">{notice.text}</p>
                  {(notice.code || notice.eventId) && (
                    <details className="mt-2 text-[11px] text-rose-800">
                      <summary className="cursor-pointer font-semibold">Szczegóły techniczne</summary>
                      {notice.code && <p>Kod: {notice.code}</p>}
                      {notice.eventId && <p>Numer zdarzenia: {notice.eventId}</p>}
                    </details>
                  )}
                </div>
              )}
              {errors.length > 0 && (
                <div className="p-3 rounded-xl border border-rose-300 bg-rose-50 text-rose-900">
                  <p className="font-bold">Uzupełnij:</p>
                  <ul className="list-disc pl-4 mt-1">{errors.map((error) => <li key={error}>{error}</li>)}</ul>
                </div>
              )}

              <div className={`bg-slate-50 border rounded-xl p-4 space-y-3 ${missing.address ? "border-rose-400" : "border-slate-200"}`}>
                <IssuePatientCard patient={details} patientId={patientId} onChange={setDetails} onSavedToRecord={onPatientSaved} />
                <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-3">
                  <div className="text-[11px] font-semibold mb-1">Tryb skierowania *</div>
                  <div className="inline-flex border rounded-lg p-0.5 bg-white">
                    <button type="button" onClick={() => set({ priority: "normal" })} className={`px-3 py-1 rounded-md font-semibold ${priority === "normal" ? "bg-blue-600 text-white" : ""}`}>Zwykły</button>
                    <button type="button" onClick={() => set({ priority: "urgent" })} className={`px-3 py-1 rounded-md font-semibold ${priority === "urgent" ? "bg-rose-600 text-white" : ""}`}>Pilny (cito!)</button>
                  </div>
                </div>
                {hasNfz ? (
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={isNfzFunded} onChange={(e) => setIsNfzFunded(e.target.checked)} />
                    <span>Skierowanie do realizacji w ramach NFZ</span>
                  </label>
                ) : referralType === "hospital_treatment" ? (
                  <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-emerald-900">Pacjent może zrealizować to skierowanie w szpitalu w ramach NFZ. Skierowanie do szpitala może wystawić każdy lekarz, także w placówce prywatnej.</p>
                ) : (
                  <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">Skierowanie prywatne – pacjent nie zrealizuje go w ramach NFZ. Centrum Medyczne 7 nie ma umowy z NFZ.</p>
                )}
              </div>

              <label className="block font-bold text-slate-800">Typ skierowania *</label>
              <select value={referralType} onChange={(e) => changeType(e.target.value)} className={`${inputClass} h-10`}>
                {REFERRAL_TYPES.filter((row) => !nurse || row.value === "diagnostic_exam").map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}
              </select>

              <div className="relative">
                <div className="flex justify-between mb-1">
                  <label className="font-bold">Skierowanie do *</label>
                  <span className="text-[10px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded">{RESORT_HINTS[referralType]}</span>
                </div>
                <input
                  value={targetSearch}
                  onFocus={() => setTargetOpen(true)}
                  onBlur={() => setTargetOpen(false)}
                  onKeyDown={(e) => { if (e.key === "Escape") setTargetOpen(false); }}
                  onChange={(e) => { set({ target: e.target.value }); setTargetOpen(true); }}
                  className={`${inputClass} ${missing.target && !target.code ? missingClass : ""}`}
                  placeholder="Kod resortowy lub nazwa komórki"
                />
                {targetRow && !targetRow.types.includes(referralType) && (
                  <p className="mt-1 text-[11px] font-semibold text-amber-700">Ta komórka nie pasuje do typu „{typeLabel}”.</p>
                )}
                {targetOpen && (
                  <div className="absolute z-20 left-0 right-0 mt-1 bg-white border rounded-xl shadow-xl max-h-80 overflow-y-auto">
                    <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white px-3 py-1.5 text-[10px] text-slate-500">
                      <span>{resortError || (isAdminUser ? `Wykaz kodów komórek (cz. VIII kodu resortowego)${versionDate ? `, wersja ${versionDate}` : ""} · ${targetBlocks.reduce((sum, b) => sum + b.rows.length, 0)} pozycji` : "Wybierz komórkę z listy")}</span>
                      <button type="button" onMouseDown={(e) => { e.preventDefault(); setTargetOpen(false); }} className="font-semibold text-slate-500">Zamknij listę</button>
                    </div>
                    {targetBlocks.map((block) => {
                      const groups = [];
                      block.rows.forEach((item) => {
                        let group = groups[groups.length - 1];
                        if (!group || group.name !== item.group) {
                          group = { name: item.group, rows: [] };
                          groups.push(group);
                        }
                        group.rows.push(item);
                      });
                      return groups.length ? (
                        <div key={block.title}>
                          <div className={`px-3 py-1 text-[10px] font-bold uppercase tracking-wide ${block.strong ? "bg-blue-50 text-blue-800" : "bg-slate-100 text-slate-500"}`}>{block.title}</div>
                          {groups.map((group) => (
                            <div key={`${block.title}-${group.name}`}>
                              <div className="border-b border-slate-100 bg-slate-50 px-3 py-1 text-[10px] font-semibold text-slate-500">{group.name}</div>
                              {group.rows.map((item) => (
                                <button key={`${block.title}-${item.code}`} type="button" onMouseDown={() => { set({ target: item.full }); setTargetOpen(false); }} className={`w-full text-left px-3 py-1.5 hover:bg-blue-50 ${block.strong ? "" : "text-slate-500"}`}>
                                  <span className="font-mono font-bold text-blue-700 mr-2">{item.code}</span>{item.name}{block.note && <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">{block.note}</span>}
                                </button>
                              ))}
                            </div>
                          ))}
                        </div>
                      ) : null;
                    })}
                    {!targetBlocks.some((b) => b.rows.length) && <div className="px-3 py-3 text-center text-[11px] text-slate-500">Brak komórki o takim kodzie lub nazwie.</div>}
                    <div className="flex items-center justify-between gap-2 border-t bg-slate-50 px-3 py-1.5 text-[10px] text-slate-500">
                      <span>Komórki dla dzieci mają kod nieparzysty, o jeden wyższy (np. 1610 → 1611).</span>
                      <button type="button" onMouseDown={(e) => { e.preventDefault(); setShowAll((v) => !v); }} className="shrink-0 font-semibold text-blue-700">{showAll ? "Pokaż tylko pasujące" : "Pokaż wszystkie"}</button>
                    </div>
                  </div>
                )}
              </div>

              <div className={`bg-slate-50 border rounded-xl p-3 space-y-2 ${(missing.icd && !parseCoded(primaryIcd10).code) || (missing.procedure && !procedures.some((v) => parseCoded(v).name)) ? "border-rose-400" : ""}`}>
                <div className="grid sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-9">
                    <IcdMulti
                      label="Rozpoznanie główne (ICD-10)"
                      code={parseCoded(primaryIcd10).code}
                      name={parseCoded(primaryIcd10).name}
                      extra={extraIcd10}
                      visitDiagnoses={visitIcd}
                      onChange={(next) => set({ primaryIcd10: next.code ? formatCoded(next.code, next.name || next.code) : "", extraIcd10: next.extra || [] })}
                    />
                    {parseCoded(primaryIcd10).code.includes("*") && (
                      <p role="alert" className="mt-1 text-xs font-semibold text-amber-800">Kod z gwiazdką opisuje objaw choroby podstawowej. Jako rozpoznanie główne zwykle wpisuje się chorobę podstawową – sprawdź wybór.</p>
                    )}
                  </div>
                  <div className="sm:col-span-3">
                    <div className="font-medium text-gray-800 text-sm">Strona ciała</div>
                    <select value={site} onChange={(e) => set({ site: e.target.value })} className={`${inputClass} mt-1`}>
                      {ANATOMICAL_SITES.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}
                    </select>
                  </div>
                </div>

                <div className="pt-2 border-t space-y-2">
                  <div className="font-bold">Procedury (ICD-9) *</div>
                  {procedures.map((value, index) => (
                    <div key={index} className="relative">
                      <div className="flex gap-2">
                        <input
                          value={value}
                          onChange={(e) => searchProcedure(index, e.target.value)}
                          onBlur={() => setProcIndex(-1)}
                          onKeyDown={(e) => { if (e.key === "Escape") setProcIndex(-1); }}
                          className={inputClass}
                          placeholder="Kod lub nazwa procedury, np. USG"
                        />
                        {value ? (
                          <button type="button" onClick={() => { set({ procedures: procedures.length === 1 ? [""] : procedures.filter((_v, i) => i !== index) }); setProcIndex(-1); }} className="shrink-0 text-[11px] font-semibold text-slate-500 hover:text-slate-800">Usuń</button>
                        ) : null}
                      </div>
                      {procIndex === index && (procHits.length > 0 || value.trim().length >= 2) && (
                        <div className="mt-1 bg-white border rounded-xl max-h-72 overflow-y-auto">
                          {nurse && <p className="px-3 py-1 text-[10px] text-amber-800">Tylko badania z wykazu dla pielęgniarek i położnych.</p>}
                          {[...procHits].sort((a, b) => Number(mayOrder(b.code)) - Number(mayOrder(a.code))).slice(0, 60).map((row) => (row.group || !mayOrder(row.code) ? (
                            <p key={`${row.code}-${row.name}`} className="flex gap-2 bg-slate-50 px-3 py-1.5 text-slate-400" title="Grupa procedur – wybierz kod szczegółowy">
                              <span className="font-mono">{row.code}</span><span className="flex-1 font-semibold">{row.name}</span><span className="shrink-0 text-[10px]">{row.group ? "grupa" : "poza wykazem"}</span>
                            </p>
                          ) : (
                            <button key={`${row.code}-${row.name}`} type="button" onMouseDown={() => { set({ procedures: procedures.map((v, i) => (i === index ? `${row.code} - ${row.name || row.display || ""}` : v)) }); setProcIndex(-1); }} className="w-full text-left px-3 py-2 hover:bg-blue-50">
                              <span className="font-mono mr-2">{row.code}</span>{row.name || row.display}
                            </button>
                          )))}
                          {procHits.length > 60 && <p className="px-3 py-1.5 text-[11px] font-semibold text-amber-800">Jest więcej wyników – wpisz więcej znaków albo kod.</p>}
                          {procHits.length === 0 && procQuery === value.trim() && <p className="px-3 py-2 text-slate-500">Brak kodów ICD-9 dla „{value.trim()}”.</p>}
                          <button type="button" onMouseDown={(e) => { e.preventDefault(); setProcIndex(-1); }} className="w-full text-right px-3 py-1.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-50">Zamknij listę</button>
                        </div>
                      )}
                    </div>
                  ))}
                  <VisitImport
                    rows={visitIcd9}
                    isHeading={(row) => visitGroups.includes(row.code) || !mayOrder(row.code)}
                    headingNote={nurse ? "grupa lub poza wykazem" : "grupa – wybierz kod szczegółowy"}
                    taken={procedures.map((value) => parseCoded(value).code).filter(Boolean)}
                    limit={10}
                    onApply={(chosen) => set({ procedures: [...procedures.filter((value) => value.trim()), ...chosen.map((row) => formatCoded(row.code, row.name || row.code))] })}
                  />
                  <button type="button" onClick={() => set({ procedures: [...procedures, ""] })} className="font-bold text-blue-700">+ Dodaj procedurę (ICD-9)</button>
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                <label className="block md:col-span-2">
                  <span className="font-bold">Cel skierowania / Uzasadnienie medyczne *</span>
                  <textarea rows={3} value={justification} placeholder={PURPOSE_HINTS[referralType]} onChange={(e) => set({ justification: e.target.value })} className={`mt-1 w-full p-2 border rounded-xl ${missing.purpose && !justification.trim() ? missingClass : ""}`} />
                </label>
                <label className="block">
                  <span className="font-bold">Rozpoznanie opisowe / Przeciwwskazania</span>
                  <textarea rows={3} value={clinicalNotes} onChange={(e) => set({ clinicalNotes: e.target.value })} className="mt-1 w-full p-2 border rounded-xl" />
                </label>
                <label className="block">
                  <span className="font-bold">Badania dotychczas wykonane (opcjonalnie)</span>
                  <textarea rows={3} value={previousTests} onChange={(e) => set({ previousTests: e.target.value })} className="mt-1 w-full p-2 border rounded-xl" />
                </label>
              </div>
            </>
          )}
        </div>

        {!result && (
          <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200 bg-white px-6 py-3">
            {checkedOk && <span className="mr-auto self-center text-xs font-semibold text-emerald-700">{checkOnly ? "Dokument sprawdzony – nic nie wysłano" : "Dokument sprawdzony – gotowy do podpisu"}</span>}
            {changedSinceCheck && <span className="mr-auto self-center text-xs font-semibold text-amber-700">Zmieniono dane – sprawdź dokument ponownie przed podpisem.</span>}
            <button type="button" onClick={onClose} className="px-4 py-2 border rounded-xl font-bold text-xs">Zamknij</button>
            <ClearFormButton onConfirm={startOver} />
            <button type="button" onClick={checkDocument} disabled={checking} className="px-4 py-2 border border-slate-300 rounded-xl font-bold text-xs disabled:opacity-50">{checking ? "Sprawdzam w P1…" : "Sprawdź dokument"}</button>
            {!checkOnly && <button type="button" onClick={startSigning} disabled={!checkedOk} title={checkedOk ? "" : "Najpierw sprawdź dokument"} className="px-5 py-2.5 bg-blue-700 text-white rounded-xl font-bold text-xs disabled:cursor-not-allowed disabled:opacity-40">Zapisz i przejdź do podpisu</button>}
          </div>
        )}
      </div>

      <ReferralHistoryModal
        open={historyOpen}
        version={historyVersion}
        patientId={patientId}
        patientName={details?.name || patient?.name}
        pesel={details?.pesel || patient?.pesel}
        onClose={() => setHistoryOpen(false)}
        onDuplicate={duplicate}
        onCancelDocument={askCancel}
      />

      <P1SignDialog
        open={signOpen}
        title="Autoryzacja wystawienia e-skierowania"
        actionText="Podpisz i wyślij"
        plainText="Potwierdź wystawienie. E-skierowanie zostanie podpisane i wysłane do P1."
        offlineText="Brak połączenia – skierowanie nie zostało wysłane. Spróbuj ponownie."
        doctorLine={doctorLine}
        onClose={() => setSignOpen(false)}
        onConfirm={submit}
      />
      <CancelDocumentDialog
        document={cancelTarget ? { ...cancelTarget, service: "referral" } : null}
        patientName={details?.name || patient?.name || ""}
        onClose={() => setCancelTarget(null)}
        onCancelled={applyCancelled}
        keepsResult={(doc) => Boolean(result?.id) && result.id === doc.id}
      />
    </div>
  );
};

export default EReferralIssueModal;
