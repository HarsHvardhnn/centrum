import useEhealthDraft from "../../hooks/useEhealthDraft";
import DraftNotice from "./DraftNotice";
import ClearFormButton from "./ClearFormButton";
import React, { useEffect, useRef, useState, useMemo } from "react";
import IssueSummaryBar from "./IssueSummaryBar";
import { formatPeriod } from "./ezlaFormat";
import { ADDRESS_LIMITS, formatPostcode } from "../../utils/patientRules";
import IssuePatientCard, { normalizePatient, patientForDocument, restoreDetails } from "./IssuePatientCard";
import EZlaIssuedView from "./EZlaIssuedView";
import EZlaHistoryModal, { buildLeaveCards } from "./EZlaHistoryModal";
import CancelDocumentDialog from "./CancelDocumentDialog";
import { getIssueCellId } from "./issueCell";
import { toast } from "sonner";
import appointmentHelper from "../../helpers/appointmentHelper";
import { apiCaller } from "../../utils/axiosInstance";
import { AlertTriangle, Building2, CheckCircle2, FileCheck, History, Plus, Printer, RefreshCw, X } from "lucide-react";
import ehealthHelper, { unwrapEhealthError } from "../../helpers/ehealthHelper";
import P1SignDialog from "./P1SignDialog";
import ZusCertificateGate from "./ZusCertificateGate";
import { endZusSession, signingRequired, signingStored } from "./ehealthSigning";
import IcdField from "./IcdField";
import { icdRoot, visitDiagnosisRows } from "./visitIcd";
import { willBeSplit, RELATIONSHIPS, addDays, careBirthProblem, justificationNeeded, polishDay, relationshipFor, todayWarsaw } from "./ezlaRules";
import useEhealthRuntime from "../../hooks/useEhealthRuntime";
import { COUNTRY_NAMES } from "./countries";
import {
  continuationStart, emptyForm, formFromPayload, letterHints, malePatient, parseAddress, payerProblem, payerRow, payersAllowed, selectedPayers, validate,
} from "./ezlaForm";

const INSTITUTIONS = [
  { id: "ZUS", label: "ZUS", hint: "Ubezpieczenie chorobowe", code: "1" },
  { id: "KRUS", label: "KRUS", hint: "Rolnicy", code: "2" },
  { id: "INNE_W_POLSCE", label: "Inne w Polsce", hint: "Płatnik w Polsce inny niż ZUS i KRUS", code: "3" },
  { id: "W_INNYM_PANSTWIE", label: "Poza Polską", hint: "Ubezpieczony w innym państwie", code: "4" },
];

const LETTERS = [
  { id: "A", label: "A — niezdolność po przerwie krótszej niż 60 dni" },
  { id: "B", label: "B — niezdolność w okresie ciąży" },
  { id: "C", label: "C — niezdolność spowodowana nadużyciem alkoholu" },
  { id: "D", label: "D — gruźlica" },
  { id: "E", label: "E — choroba zakaźna (okres wylęgania)" },
];

const OFFLINE = "Brak połączenia – zwolnienie nie zostało wysłane. Spróbuj ponownie.";
// Refusals of the signature itself stay in the signing window; anything else is shown on the red screen.
const SIGNING_REFUSAL = /^(Złe hasło|Zbyt wiele|Hasło do certyfikatu|Wpisz hasło|Certyfikat ZUS wygasł|Sesja certyfikatu|Nie wgrano|Brak połączenia)/;
const newKey = () => (window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

function dayCount(from, to) {
  if (!from || !to || to < from) return 0;
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000) + 1;
}

const EZlaIssueModalInner = ({ open, onClose: closeWindow, visitId, patientId, patient, diagnoses, initialPayload, onDocumentsChanged, onPatientSaved, zusMissing, requestZus, stored }) => {
  const today = todayWarsaw();
  const { checkOnly } = useEhealthRuntime();
  // Payers of the certificate being copied: ticked again only if ZUS still lists them.
  const copying = useRef(null);
  const [copyNote, setCopyNote] = useState("");
  const [details, setDetails] = useState(() => normalizePatient(patient));
  const [facts, setFacts] = useState({ examDate: today, psychiatrist: null });
  // The saved form is put back only after the day of examination has set the first date.
  const [factsLoaded, setFactsLoaded] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [checked, setChecked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [errors, setErrors] = useState({});
  const [overlaps, setOverlaps] = useState([]);
  const [overlapOk, setOverlapOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [signOpen, setSignOpen] = useState(false);
  // One certificate per payer: `results` holds all of them, `unsent` the payers ZUS did not accept.
  const [results, setResults] = useState([]);
  const [unsent, setUnsent] = useState([]);
  const [family, setFamily] = useState([]);
  const [familyManual, setFamilyManual] = useState(false);
  const body = useRef(null);
  const [countryText, setCountryText] = useState("");
  const result = results[0] || null;
  const [failure, setFailure] = useState(null);
  const [history, setHistory] = useState({ open: false, busy: false, clinic: [], zus: [], error: "" });
  const [cancelling, setCancelling] = useState(null);
  // The patient's earlier certificates, read once when a diagnosis is chosen, for the code hints.
  const [past, setPast] = useState(null);
  const pastAsked = useRef(false);
  const [addOpen, setAddOpen] = useState(false);
  const [newPayer, setNewPayer] = useState({ name: "", nip: "", type: "1", hasPue: false });
  const [zus, setZus] = useState({ state: "loading", message: "", blocked: "", placeMissing: false, place: null });
  const [zusAddr, setZusAddr] = useState({ open: false, loading: false, list: [], message: "" });
  // ZUS limits how often patient data may be read: one download per insurance type while the window is open.
  const zusCache = useRef({});
  const payerStore = useRef({});
  const sendKey = useRef({ snapshot: "", key: "" });
  // "Odśwież": the lists from ZUS are read again, what the doctor typed stays.
  const [tick, setTick] = useState(0);
  const refreshing = useRef(false);

  // The unsent sick note is kept on the server; a copy made on purpose ("Powiel") is not overwritten by it.
  const baseDetails = useMemo(() => normalizePatient(patient), [patient]);
  const draft = useEhealthDraft({
    service: "ezla",
    visitId,
    enabled: Boolean(open) && !initialPayload && !results.length,
    ready: factsLoaded,
    dirty: Boolean(form.endDate || form.icd10),
    data: { form, details, base: baseDetails },
    restore: (saved) => {
      if (saved.form) setForm({ ...emptyForm, ...saved.form });
      // The identity number always comes from the patient's record, never from an earlier unsent form.
      const record = normalizePatient(patient);
      if (saved.details) setDetails({ ...restoreDetails(saved.details, saved.base, patient), pesel: record?.pesel || saved.details.pesel, birthDate: record?.birthDate || saved.details.birthDate });
    },
  });
  const onClose = () => {
    // Closing keeps the unsent form: it is there again when the window is opened on this visit.
    draft.keep();
    closeWindow?.();
  };
  const startOver = () => {
    draft.discard();
    reset();
    setDetails(normalizePatient(patient));
    setForm({ ...emptyForm, ...parseAddress(patient), startDate: facts.examDate, endDate: "" });
    // The employers already read from ZUS go back onto the empty form.
    if (zusCache.current[emptyForm.institution]) applyZus(zusCache.current[emptyForm.institution], emptyForm.institution);
  };

  const pesel = String(details?.pesel || "").replace(/\D/g, "");
  const male = malePatient(details);
  const chosen = selectedPayers(form);
  const withoutPue = chosen.filter((p) => !p.hasPue);
  // With nobody to send to, "do not send to the payer" is not a choice.
  const allWithoutPue = chosen.length > 0 && withoutPue.length === chosen.length;
  const root = icdRoot(form.icd10);
  const psychiatric = root.startsWith("F");
  // Only the 3-character code goes to ZUS: the name shown is always the name of that code, also after a draft is restored.
  const nameOfRoot = useRef("");
  useEffect(() => {
    if (!/^[A-Z][0-9]{2}$/.test(root) || nameOfRoot.current === root) return undefined;
    let cancelled = false;
    appointmentHelper.searchIcd10(root).then((rows) => {
      const own = (Array.isArray(rows) ? rows : []).find((row) => String(row.code || "").toUpperCase() === root);
      if (cancelled) return;
      nameOfRoot.current = root;
      if (own?.name) setForm((prev) => (icdRoot(prev.icd10) === root && prev.icdName !== own.name ? { ...prev, icdName: own.name } : prev));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [root]);
  const backdated = Boolean(form.startDate) && form.startDate < facts.examDate;
  // A leave starting in the past may be explained; more than 3 days back ZUS requires it.
  const mayExplain = Boolean(form.startDate) && (form.startDate < facts.examDate || form.startDate < today);
  const mustExplain = justificationNeeded(form.startDate, today);
  const twoCertificates = willBeSplit({ from: form.startDate, to: form.endDate, today });
  const psychiatricPast = psychiatric && Boolean(form.startDate) && form.startDate < addDays(facts.examDate, -3);
  const asksPsychiatrist = psychiatric && facts.psychiatrist === null && Boolean(form.startDate) && form.startDate < addDays(facts.examDate, -3);
  const days = dayCount(form.startDate, form.endDate);
  const careWarning = form.isCare && form.familyBirth ? careBirthProblem({ relationship: form.relationship, birth: form.familyBirth, from: form.startDate, today }) : "";

  const reset = () => {
    setChecked(false);
    setOverlaps([]);
    setOverlapOk(false);
    setErrors({});
  };
  const patch = (partial) => {
    reset();
    setForm((prev) => ({ ...prev, ...partial }));
  };

  useEffect(() => {
    if (!open) return undefined;
    const base = { ...emptyForm, ...parseAddress(patient) };
    const seeded = initialPayload ? formFromPayload(initialPayload, base) : base;
    copying.current = initialPayload ? seeded.payers.map((p) => p.identifier) : null;
    setCopyNote("");
    setDetails(normalizePatient(patient));
    setForm({ ...seeded, startDate: today, endDate: "" });
    reset();
    setResults([]);
    setUnsent([]);
    setFamily([]);
    setFamilyManual(false);
    setFailure(null);
    zusCache.current = {};
    payerStore.current = {};
    setPast(null);
    pastAsked.current = false;
    let alive = true;
    ehealthHelper.ezlaRules(visitId).then((res) => {
      if (!alive || !res?.data?.examDate) return;
      setFacts(res.data);
      setFactsLoaded(true);
      // "Od" starts on the day of examination (the visit date).
      const start = initialPayload ? continuationStart(initialPayload.to, res.data.examDate, false) : res.data.examDate;
      setForm((prev) => ({ ...prev, startDate: start }));
    }).catch((err) => toast.error(unwrapEhealthError(err).message, { id: "ezla" }));
    return () => { alive = false; };
  }, [open]);

  const applyZus = (data, institution) => {
    const remote = Array.isArray(data.payers) ? data.payers.map(payerRow) : [];
    setZus({
      state: remote.length ? "ok" : "failed",
      message: data.message || "",
      blocked: data.canIssue === false ? "Lekarz nie ma uprawnienia do wystawienia zwolnienia na ten dzień." : "",
      placeMissing: Boolean(data.placeMissing),
      place: data.place || null,
    });
    setFamily(Array.isArray(data.family) ? data.family : []);
    // A copy takes the payer list ZUS holds today; the patient may have changed job.
    const previous = copying.current;
    if (previous && remote.length) {
      copying.current = null;
      if (previous.length && !remote.some((p) => previous.includes(p.identifier))) setCopyNote("Poprzedniego płatnika nie ma już na liście ZUS – wybierz płatnika.");
    }
    setForm((prev) => {
      if (prev.institution !== institution) return prev;
      const next = { ...prev };
      if (refreshing.current && remote.length) {
        // The employers ZUS holds now; ones added by hand and the ticked choice stay.
        refreshing.current = false;
        const ticked = prev.payers.filter((p) => prev.selectedPayerIds.includes(p.id)).map((p) => p.identifier);
        next.payers = [...remote, ...prev.payers.filter((p) => !remote.some((r) => r.identifier === p.identifier))];
        next.selectedPayerIds = next.payers.filter((p) => ticked.includes(p.identifier)).map((p) => p.id);
      } else if (previous && remote.length) {
        next.payers = remote;
        next.selectedPayerIds = remote.filter((p) => previous.includes(p.identifier)).map((p) => p.id);
      } else if (!prev.payers.length && remote.length) {
        next.payers = remote;
        next.selectedPayerIds = [remote[0].id];
      }
      return next;
    });
  };

  const loadedFor = useRef("");
  useEffect(() => {
    if (!open || !patientId || pesel.length !== 11) return undefined;
    if (loadedFor.current && loadedFor.current !== pesel) {
      zusCache.current = {};
      payerStore.current = {};
      setFamily([]);
      setForm((prev) => ({ ...prev, payers: [], selectedPayerIds: [], familyName: "", familyBirth: "" }));
      // Hints from earlier certificates belong to the old number.
      setPast(null);
      pastAsked.current = false;
    }
    loadedFor.current = pesel;
    if (zusMissing) {
      setZus((prev) => ({ ...prev, state: "needs-cert" }));
      return undefined;
    }
    const institution = form.institution;
    if (zusCache.current[institution]) {
      applyZus(zusCache.current[institution], institution);
      return undefined;
    }
    let alive = true;
    setZus((prev) => ({ ...prev, state: "loading", message: "" }));
    ehealthHelper.ezlaContext(patientId, institution).then((res) => {
      if (!alive) return;
      const data = res?.data || {};
      zusCache.current[institution] = data;
      applyZus(data, institution);
    }).catch((err) => { if (alive) setZus((prev) => ({ ...prev, state: "failed", message: unwrapEhealthError(err).message })); });
    return () => { alive = false; };
  }, [open, patientId, form.institution, zusMissing, pesel, tick]);

  useEffect(() => {
    if (!open || !root || zusMissing || pastAsked.current || pesel.length !== 11) return;
    pastAsked.current = true;
    ehealthHelper.ezlaHistory({ patientId }).then((res) => {
      const data = res?.data || {};
      setPast(buildLeaveCards(data.clinic, data.zus, patient?.pwz));
    }).catch(() => { pastAsked.current = false; });
  }, [open, root, zusMissing, pesel, tick]);

  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [results.length, results.map((r) => r.status).join(), failure]);
  useEffect(() => {
    // The overlap warning sits under the form: scroll the form itself, never the window around it.
    if (overlaps.length) body.current?.scrollTo({ top: body.current.scrollHeight, behavior: "smooth" });
  }, [overlaps]);

  if (!open) return null;
  const refresh = () => {
    zusCache.current = {};
    pastAsked.current = false;
    refreshing.current = true;
    ehealthHelper.ezlaRules(visitId).then((res) => { if (res?.data?.examDate) setFacts(res.data); }).catch(() => {});
    setTick((n) => n + 1);
    toast.success("Odświeżono dane z ZUS i historię e-ZLA. Wpisane dane zostały.", { id: "ezla-refresh" });
  };
  const hints = letterHints({ icd: root, from: form.startDate, cards: past, letters: form.letters });

  const switchInstitution = (next) => {
    if (next === form.institution) return;
    payerStore.current[form.institution] = { payers: form.payers, selectedPayerIds: form.selectedPayerIds };
    const kept = payerStore.current[next] || { payers: [], selectedPayerIds: [] };
    patch({ institution: next, ...(payersAllowed(next) ? kept : { payers: [], selectedPayerIds: [] }) });
  };

  const toggleAbroad = (abroad) => {
    if (abroad) {
      const { postalCode, city, street, houseNumber, apartment } = form;
      patch({ stayAbroad: true, homeAddress: { postalCode, city, street, houseNumber, apartment }, postalCode: "", city: "", street: "", houseNumber: "", apartment: "", stayCountry: "" });
    } else {
      patch({ stayAbroad: false, stayCountry: "", ...(form.homeAddress || parseAddress(details)) });
    }
  };

  const loadZusAddresses = async () => {
    if (zusMissing) {
      try { await requestZus(); } catch { return; }
    }
    if (zusCache.current.addresses) {
      setZusAddr({ open: true, loading: false, ...zusCache.current.addresses });
      return;
    }
    setZusAddr({ open: true, loading: true, list: [], message: "" });
    try {
      const res = await ehealthHelper.ezlaAddresses(patientId);
      const data = res?.data || {};
      const found = { list: Array.isArray(data.addresses) ? data.addresses : [], message: data.message || "" };
      if (found.list.length) zusCache.current.addresses = found;
      setZusAddr({ open: true, loading: false, ...found });
    } catch (err) {
      setZusAddr({ open: true, loading: false, list: [], message: unwrapEhealthError(err).message });
    }
  };

  const pickZusAddress = (row) => {
    patch({ postalCode: row.postalCode, city: row.city, street: row.street, houseNumber: row.houseNumber, apartment: row.apartment, stayAbroad: false, stayCountry: "" });
    setZusAddr({ open: false, loading: false, list: [], message: "" });
  };

  const fetchHistory = async () => {
    const res = await ehealthHelper.ezlaHistory({ patientId });
    const data = res?.data || {};
    return { clinic: Array.isArray(data.clinic) ? data.clinic : [], zus: Array.isArray(data.zus) ? data.zus : [], error: data.zusError || "" };
  };

  const loadHistory = async () => {
    setHistory({ open: true, busy: true, clinic: [], zus: [], error: "" });
    try {
      const data = await fetchHistory();
      setHistory({ open: true, busy: false, ...data });
    } catch (err) {
      setHistory({ open: true, busy: false, clinic: [], zus: [], error: unwrapEhealthError(err).message });
    }
  };

  const currentErrors = () => {
    const found = validate(form, { patient: details, examDate: facts.examDate, today, psychiatrist: facts.psychiatrist });
    if (zus.blocked) found.permission = zus.blocked;
    if (zus.placeMissing) found.place = "Wybierz miejsce wystawiania e-zwolnień: Moje konto → Certyfikat ZUS.";
    return found;
  };

  const runCheck = async () => {
    const found = currentErrors();
    setErrors(found);
    const first = Object.values(found)[0];
    if (first) {
      setChecked(false);
      toast.error(first, { id: "ezla" });
      return;
    }
    setChecking(true);
    let clash = [];
    try {
      const data = await fetchHistory();
      const cards = buildLeaveCards(data.clinic, data.zus, patient?.pwz);
      setPast(cards);
      clash = cards.filter((c) => !c.cancelled && c.from && c.to && c.from <= form.endDate && c.to >= form.startDate);
    } catch {
      /* the server checks the overlap again before sending */
    }
    setChecking(false);
    setOverlaps(clash);
    if (!checkOnly) setOverlapOk(false);
    setChecked(true);
    // In check-only mode this one button goes on to the verification; there is nothing to sign and send.
    if (checkOnly) {
      if (!clash.length || overlapOk) {
        if (!zus.blocked && !zus.placeMissing && pesel.length === 11) await openSign();
      } else toast.warning("Pacjent ma już aktywne e-ZLA na te dni. Potwierdź ostrzeżenie i sprawdź ponownie.", { id: "ezla" });
      return;
    }
    if (clash.length) toast.warning("Pacjent ma już aktywne e-ZLA na te dni. Przeczytaj ostrzeżenie i potwierdź.", { id: "ezla" });
    else toast.success("Dokument sprawdzony – gotowy do podpisu.", { id: "ezla" });
  };

  const openSign = async () => {
    if (zusMissing) {
      try { await requestZus(); } catch (err) { toast.error(err.message, { id: "ezla" }); return; }
    }
    setSignOpen(true);
  };

  const submit = async () => {
    const found = currentErrors();
    if (Object.keys(found).length) {
      setErrors(found);
      setChecked(false);
      setSignOpen(false);
      return;
    }
    const relation = RELATIONSHIPS.find((r) => r.label === form.relationship);
    const payload = {
      visitId: visitId || undefined,
      patientId,
      doctorName: patient?.doctorName || "",
      pwz: patient?.pwz || "",
      patientForDocument: {
        ...patientForDocument(details),
        street: form.street.trim(),
        houseNumber: form.houseNumber.trim(),
        unitId: form.apartment.trim(),
        city: form.city.trim(),
        postalCode: form.postalCode.trim(),
        country: form.stayAbroad ? form.stayCountry : "Polska",
      },
      institution: form.institution,
      from: form.startDate,
      to: form.endDate,
      suggestion: form.suggestion,
      icd10: root,
      icdName: form.icdName,
      postalCode: form.postalCode.trim(),
      city: form.city.trim(),
      street: form.street.trim(),
      houseNumber: form.houseNumber.trim(),
      apartment: form.apartment.trim(),
      stayAbroad: form.stayAbroad,
      stayCountry: form.stayAbroad ? form.stayCountry : "",
      addressOfStay: [form.street, form.houseNumber, form.apartment && `m. ${form.apartment}`, form.postalCode, form.city, form.stayAbroad ? form.stayCountry : ""].filter(Boolean).join(", "),
      hospitalFrom: form.isHospital ? form.hospitalStart : undefined,
      hospitalTo: form.isHospital ? form.hospitalEnd : undefined,
      familyCare: form.isCare,
      familyMemberCode: form.isCare ? relation?.code : undefined,
      familyMemberDate: form.isCare ? form.familyBirth : undefined,
      relationship: form.isCare ? form.relationship : "",
      familyName: form.isCare ? form.familyName.trim() : "",
      disease1: form.letters[0] || "",
      disease2: form.letters[1] || "",
      disease3: form.letters[2] || "",
      disease4: form.letters[3] || "",
      reasonInPast: mayExplain ? form.reasonInPast.trim() : "",
      psychiatristConfirmed: asksPsychiatrist && form.psychiatristConfirmed,
      overlapConfirmed: overlaps.length > 0 && overlapOk,
      // With some payers on PUE the server decides per payer: only those without a profile are not sent to.
      doNotSend: Boolean(form.doNotSend || allWithoutPue),
      zoz: Boolean(form.zoz),
      payers: payersAllowed(form.institution) ? chosen.map((p) => ({ type: p.type, id: p.identifier, name: p.company || p.name, hasPue: p.hasPue })) : [],
      cellId: getIssueCellId() || undefined,
    };
    // The same document sent twice (a lost connection) carries the same key, so ZUS gets it once.
    const snapshot = JSON.stringify(payload);
    if (sendKey.current.snapshot !== snapshot) sendKey.current = { snapshot, key: newKey() };
    setBusy(true);
    try {
      const res = await ehealthHelper.submitEzla({ visitId, patientId, payload, idempotencyKey: sendKey.current.key });
      if (!res?.success || !res.data) throw new Error(res?.error?.message || "Brak odpowiedzi o dokumencie.");
      const doc = res.data;
      sendKey.current = { snapshot: "", key: "" };
      setSignOpen(false);
      if (doc.status === "failed" && !(doc.batch?.documents.length > 1)) {
        setFailure({ message: doc.error?.message || "ZUS nie podał przyczyny.", eventId: doc.error?.eventId || doc.payload?.correlationId || "" });
      } else {
      }
      const all = doc.batch?.documents || [doc];
      if (doc.status !== "failed" || all.length > 1) {
        setFailure(null);
        draft.discard();
        setResults(all);
        setUnsent(doc.batch?.failed || []);
        if (res.licenseWarning) toast.warning(res.licenseWarning);
        const sent = all.filter((d) => ["submitted", "issued"].includes(d.status) && !d.payload?.sandboxOnly).length;
        if (sent) toast.success(sent > 1 ? `Wysłano do ZUS ${sent} e-ZLA.` : "e-ZLA wysłane do ZUS.", { id: "ezla" });
        else toast.info("Tryb testowy – dokument tylko sprawdzony, nie wysłano do ZUS.", { id: "ezla" });
      }
      onDocumentsChanged?.(doc);
    } catch (err) {
      const info = unwrapEhealthError(err);
      if (info.offline) {
        setSignOpen(false);
        setFailure({ message: OFFLINE, offline: true });
        return;
      }
      sendKey.current = { snapshot: "", key: "" };
      if (SIGNING_REFUSAL.test(info.message)) throw new Error(info.message);
      setSignOpen(false);
      if (/^Pacjent ma już aktywne e-ZLA/.test(info.message)) {
        setChecked(false);
        setErrors({ overlap: info.message });
        toast.error(info.message, { id: "ezla" });
        return;
      }
      setFailure({ message: info.message, eventId: info.eventId });
    } finally {
      setBusy(false);
    }
  };

  const duplicate = (doc, cancelled) => {
    const base = { ...emptyForm, ...parseAddress(details) };
    const next = formFromPayload(doc.payload, base);
    payerStore.current = {};
    const current = (zusCache.current[next.institution]?.payers || []).map(payerRow);
    const payers = current.length ? current : next.payers;
    const ticked = payers.filter((p) => next.payers.some((old) => old.identifier === p.identifier)).map((p) => p.id);
    setForm({ ...next, payers, selectedPayerIds: ticked, startDate: continuationStart(doc.payload?.to, facts.examDate, cancelled), endDate: "" });
    reset();
    setResults([]);
    setUnsent([]);
    setFailure(null);
    setHistory((prev) => ({ ...prev, open: false }));
    toast.success("Dane zwolnienia wstawiono do formularza. Wpisz datę „Do” i sprawdź dokument.", { id: "ezla" });
  };

  const toggleLetter = (code) => {
    if (code === "B" && male) return;
    const has = form.letters.includes(code);
    patch({ letters: has ? form.letters.filter((c) => c !== code) : [...form.letters, code].slice(0, 4) });
  };

  const payerDigits = newPayer.nip.replace(/\D/g, "");
  const wantedDigits = newPayer.type === "2" ? 11 : 10;
  const identifierError = newPayer.type !== "3" && payerDigits.length >= wantedDigits
    ? payerDigits.length > wantedDigits ? `${newPayer.type === "2" ? "PESEL" : "NIP"} ma ${wantedDigits} cyfr.` : payerProblem({ type: newPayer.type, identifier: payerDigits, name: newPayer.name.trim() || "nowy" })
    : "";

  const addPayer = () => {
    if (identifierError) return;
    const raw = newPayer.nip.replace(/\s/g, "");
    const type = newPayer.type || "1";
    const identifier = type === "3" ? raw : raw.replace(/\D/g, "");
    const problem = !newPayer.name.trim() ? "Wpisz nazwę płatnika."
      : type === "1" && identifier.length !== 10 ? "NIP musi mieć 10 cyfr."
        : type === "2" && identifier.length !== 11 ? "PESEL płatnika musi mieć 11 cyfr."
          : !identifier ? "Wpisz serię i numer paszportu płatnika." : payerProblem({ type, identifier, name: newPayer.name.trim() });
    if (problem) {
      toast.error(problem, { id: "ezla-payer" });
      return;
    }
    const row = payerRow({ type, identifier, name: newPayer.name.trim(), hasPue: newPayer.hasPue }, form.payers.length);
    patch({ payers: [...form.payers.filter((p) => p.id !== row.id), row], selectedPayerIds: [...new Set([...form.selectedPayerIds, row.id])] });
    setAddOpen(false);
    setNewPayer({ name: "", nip: "", type: "1", hasPue: false });
  };

  const togglePayer = (id) => patch({
    selectedPayerIds: form.selectedPayerIds.includes(id) ? form.selectedPayerIds.filter((x) => x !== id) : [...form.selectedPayerIds, id],
  });

  const banner = zus.blocked || errors.patient || (zus.placeMissing ? "Nie wybrano miejsca wystawiania e-zwolnień. Wybierz je w: Moje konto → Certyfikat ZUS." : "")
    || (pesel.length !== 11 ? "Nie można wystawić e-ZLA pacjentowi bez numeru PESEL. Dokument nie może być wystawiony bez PESEL." : "");
  const blockedSend = Boolean(zus.blocked || zus.placeMissing || pesel.length !== 11) || (overlaps.length > 0 && !overlapOk);
  const messages = [...new Set(Object.values(errors))];
  // Date mistakes show while typing, not only after „Sprawdź dokument”.
  const typed = form.startDate && form.endDate ? currentErrors() : {};
  const shownError = (field) => errors[field] || (["startDate", "endDate", "hospital", "familyBirth"].includes(field) && (field !== "familyBirth" || form.familyBirth) && (field !== "hospital" || (form.hospitalStart && form.hospitalEnd)) ? typed[field] : "");
  const err = (field) => (shownError(field) ? <p className="mt-1 text-xs font-normal text-rose-700">{shownError(field)}</p> : null);
  const nameOfPayer = (p) => p.company || p.name;
  const nextDay = overlaps.length ? addDays(overlaps.map((c) => c.to).sort().pop(), 1) : "";
  const live = result && !result.payload?.sandboxOnly;
  const choice = (on) => `rounded-lg border px-3 py-2 text-sm ${on ? "border-indigo-600 bg-indigo-50 font-semibold" : "border-slate-200"}`;
  const quick = "rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50";

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4">
      <div className="flex max-h-[92dvh] w-full max-w-[1360px] flex-col overflow-clip rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 bg-indigo-800 px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/10"><FileCheck size={22} /></span>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-indigo-200">{zus.place?.name || "Centrum Medyczne 7"} • Zakład Ubezpieczeń Społecznych</p>
              <h3 className="text-lg font-bold">{failure ? "e-ZLA nie zostało wystawione" : "Moduł wystawiania e-ZLA"}</h3>
              {zus.place && <p className="text-xs text-indigo-100">Miejsce udzielania świadczeń (z ZUS): {zus.place.address} · NIP {zus.place.nip}</p>}
              {!zus.place && zus.state === "loading" && !zusMissing && pesel.length === 11 && <p role="status" className="text-xs text-indigo-200">Wczytywanie miejsca udzielania świadczeń z ZUS…</p>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {live && results.length === 1 && (
              <button type="button" onClick={() => ehealthHelper.previewDocument("ezla", result.id).catch((e) => toast.error(unwrapEhealthError(e).message, { id: "ezla" }))} className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-slate-900/40 px-3 py-1.5 text-xs font-semibold hover:bg-slate-900/60">
                <Printer size={14} /> Podgląd PDF ZUS ZLA
              </button>
            )}
            {!result && !failure && (
              <button type="button" onClick={refresh} className="inline-flex items-center gap-1 rounded-lg border border-indigo-400 px-3 py-1.5 text-xs font-semibold hover:bg-indigo-700">
                <RefreshCw size={14} /> Odśwież
              </button>
            )}
            <button type="button" onClick={loadHistory} className="inline-flex items-center gap-1 rounded-lg border border-indigo-400 px-3 py-1.5 text-xs font-semibold hover:bg-indigo-700">
              <History size={14} /> Historia e-ZLA pacjenta
            </button>
            <button type="button" onClick={onClose} aria-label="Zamknij" className="rounded-full p-1 hover:bg-indigo-700"><X size={18} /></button>
          </div>
        </div>

        <IssueSummaryBar hideEwus destination="ZUS" patientName={details?.name} pesel={pesel} birthDate={details?.birthDate} doctorName={patient?.doctorName} pwz={patient?.pwz} patientId={patientId} visitId={visitId} issued={Boolean(result)} issuedCellId={result?.payload?.cellId} />
        {zusMissing && (
          <div className="flex flex-wrap items-center gap-3 border-b border-amber-200 bg-amber-50 px-6 py-2 text-xs text-amber-900">
            <span><strong>Nie masz wgranego certyfikatu ZUS.</strong> Bez pliku certyfikatu (z pendrive’a) i hasła nie wyślesz e-ZLA – wczytaj go teraz albo wgraj na stałe w „Moje ustawienia e-Zdrowie”, zanim wypełnisz formularz.</span>
            <button type="button" onClick={() => requestZus().catch(() => {})} className="rounded-lg border border-amber-700 px-2.5 py-1 font-semibold text-amber-900">Wczytaj certyfikat teraz</button>
          </div>
        )}
        {banner && !result && !failure && <div role="alert" className="border-b border-rose-200 bg-rose-50 px-6 py-2 text-sm font-semibold text-rose-800">{banner}</div>}

        {!result && !failure && <DraftNotice at={draft.restoredAt} onStartOver={startOver} />}
        <div ref={body} className="min-h-0 flex-1 overflow-y-auto p-5">
          {failure ? (
            <div className="mx-auto max-w-2xl space-y-4">
              <div className="rounded-2xl border-2 border-rose-200 bg-rose-50 p-6 text-center">
                <p className="text-sm font-bold text-rose-800">{failure.offline ? failure.message : "Nie udało się wysłać e-ZLA do ZUS."}</p>
                {!failure.offline && <p className="mt-2 text-sm text-rose-700">{failure.message} Popraw dane i spróbuj ponownie.</p>}
                {failure.eventId && <p className="mt-3 text-[11px] text-slate-500">Numer zdarzenia: {failure.eventId}</p>}
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={onClose} className="rounded-xl border px-5 py-2.5 text-xs font-bold">Wróć do karty wizyty</button>
                <button type="button" onClick={() => { setFailure(null); if (!failure.offline) setChecked(false); }} className="rounded-xl bg-indigo-700 px-5 py-2.5 text-xs font-bold text-white">Popraw zwolnienie</button>
              </div>
            </div>
          ) : result ? (
            <div className="space-y-6">
              {unsent.length > 0 && (
                <div role="alert" className="mx-auto max-w-4xl rounded-xl border-2 border-rose-300 bg-rose-50 p-4 text-sm text-rose-800">
                  <p className="font-bold">Nie dla wszystkich płatników wystawiono e-ZLA:</p>
                  {unsent.map((row) => <p key={row.payer.id}>{row.payer.name || row.payer.id}: {row.message}</p>)}
                </div>
              )}
              {results.map((doc, index) => {
                const payer = doc.payload?.payers?.[0];
                return (
                  <section key={doc.id} className="space-y-2">
                    {results.length > 1 && <h4 className="mx-auto max-w-4xl text-sm font-bold text-slate-800">e-ZLA {index + 1} z {results.length} · płatnik: {payer?.name || payer?.id}{doc.payload?.split ? ` · ${formatPeriod(doc.payload.from, doc.payload.to)}` : ""}</h4>}
                    {doc.status === "failed" ? (
                      <p role="alert" className="mx-auto max-w-4xl rounded-xl border-2 border-rose-300 bg-rose-50 p-4 text-sm text-rose-800">Nie wysłano: {doc.error?.message || "ZUS nie podał przyczyny."}</p>
                    ) : (
                      <EZlaIssuedView
                        result={doc}
                        days={dayCount(String(doc.payload?.from || "").slice(0, 10), String(doc.payload?.to || "").slice(0, 10))}
                        busy={busy}
                        onPreview={() => ehealthHelper.previewDocument("ezla", doc.id).catch((e) => toast.error(unwrapEhealthError(e).message, { id: "ezla" }))}
                        onPrint={() => ehealthHelper.printDocument("ezla", doc.id).catch((e) => toast.error(unwrapEhealthError(e).message, { id: "ezla" }))}
                        onCancel={() => setCancelling({ ...doc, service: "ezla", patientName: details?.name })}
                        onClose={onClose}
                      />
                    )}
                  </section>
                );
              })}
              {(unsent.length > 0 || results.some((d) => d.status === "failed")) && (
                <div className="flex justify-center">
                  <button type="button" onClick={() => {
                    const failedIds = [...unsent.map((u) => u.payer.id), ...results.filter((d) => d.status === "failed").map((d) => d.payload?.payers?.[0]?.id)];
                    setForm((prev) => ({ ...prev, selectedPayerIds: prev.payers.filter((p) => failedIds.includes(p.identifier)).map((p) => p.id) }));
                    reset();
                    setResults([]);
                    setUnsent([]);
                  }} className="rounded-xl bg-indigo-700 px-5 py-2.5 text-xs font-bold text-white">Popraw i wyślij dla tych płatników</button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div className="space-y-4">
                <IssuePatientCard sendsCode={false} peselOnlyWithRecord patient={details} patientId={patientId} onChange={(next) => { reset(); setDetails(next); }} onSavedToRecord={onPatientSaved} />
                <section className="rounded-xl border border-slate-200 p-4">
                  <h4 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">Miejsce ubezpieczenia *</h4>
                  <div className="grid grid-cols-2 gap-2">
                    {INSTITUTIONS.map((item) => (
                      <button key={item.id} type="button" onClick={() => switchInstitution(item.id)} className={`rounded-lg border px-3 py-2 text-left ${form.institution === item.id ? "border-indigo-600 bg-indigo-50" : "border-slate-200"}`}>
                        <span className="block text-sm font-bold">{item.label} <span className="text-[10px] text-slate-400">({item.code})</span></span>
                        <span className="text-[11px] text-slate-500">{item.hint}</span>
                      </button>
                    ))}
                  </div>
                  {form.institution === "W_INNYM_PANSTWIE" && pesel.length === 11 && (
                    <p className="mt-2 text-xs text-amber-800">Pacjent ma polski PESEL. Wybierz „Poza Polską” tylko wtedy, gdy pacjent jest ubezpieczony w innym kraju (np. pracuje i płaci składki za granicą). Jeśli pracuje w Polsce – wybierz ZUS.</p>
                  )}
                </section>

                <section className="rounded-xl border border-slate-200 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">Adres pobytu w czasie niezdolności</h4>
                    <div className="flex items-center gap-3">
                      <button type="button" onClick={() => patch({ ...parseAddress(details), stayAbroad: false, stayCountry: "" })} className="text-xs font-semibold text-indigo-700">Adres z kartoteki</button>
                      <button type="button" onClick={loadZusAddresses} className="text-xs font-semibold text-indigo-700">Załaduj adres z systemu ZUS</button>
                    </div>
                  </div>
                  <label className="mb-3 flex items-center gap-2 text-xs text-slate-700">
                    <input type="checkbox" checked={form.stayAbroad} onChange={(e) => toggleAbroad(e.target.checked)} />
                    Pobyt poza Polską
                  </label>
                  {zusAddr.open && (
                    <div className="mb-3 rounded-lg border border-indigo-200 bg-indigo-50/50 p-2">
                      <div className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-600">
                        <span>Adresy pacjenta w ZUS (wg PESEL)</span>
                        <button type="button" onClick={() => setZusAddr({ open: false, loading: false, list: [], message: "" })} aria-label="Zamknij">×</button>
                      </div>
                      {zusAddr.loading && <p className="text-xs text-slate-500">Pobieranie z ZUS…</p>}
                      {!zusAddr.loading && zusAddr.message && <p className="text-xs text-amber-800">{zusAddr.message}</p>}
                      <div className="space-y-1">
                        {zusAddr.list.map((row, index) => (
                          <button key={index} type="button" onClick={() => pickZusAddress(row)} className="block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-xs hover:border-indigo-500">
                            <span className="font-semibold">{[row.street, [row.houseNumber, row.apartment].filter(Boolean).join("/")].filter(Boolean).join(" ") || "—"}</span>
                            <span className="block text-slate-500">{[row.postalCode, row.city].filter(Boolean).join(" ")}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {form.stayAbroad && (
                    <label className="mb-2 block text-xs font-semibold text-slate-600">Państwo pobytu w czasie choroby *
                      <input list="ezla-countries" value={countryText} placeholder="Zacznij pisać nazwę państwa" onChange={(e) => {
                        setCountryText(e.target.value);
                        const found = COUNTRY_NAMES.find((c) => c.toLowerCase() === e.target.value.trim().toLowerCase());
                        patch({ stayCountry: found || "" });
                      }} className="mt-1 w-full rounded-lg border px-2 py-2 text-sm font-normal" />
                      <datalist id="ezla-countries">{COUNTRY_NAMES.map((c) => <option key={c} value={c} />)}</datalist>
                      {err("stayCountry")}
                    </label>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <Field label={form.stayAbroad ? "Kod pocztowy zagraniczny *" : "Kod pocztowy *"} value={form.postalCode} onChange={(v) => patch({ postalCode: form.stayAbroad ? v.slice(0, 9) : formatPostcode(v) })} placeholder={form.stayAbroad ? "do 9 znaków" : "00-000"} maxLength={form.stayAbroad ? 9 : 6} error={errors.postalCode} />
                    <Field label="Miejscowość *" value={form.city} onChange={(v) => patch({ city: v })} maxLength={ADDRESS_LIMITS.city} error={errors.city} />
                    <Field label="Ulica *" value={form.street} onChange={(v) => patch({ street: v })} maxLength={ADDRESS_LIMITS.street} className="col-span-2" error={errors.street} />
                    <Field label="Nr domu *" value={form.houseNumber} onChange={(v) => patch({ houseNumber: v })} maxLength={ADDRESS_LIMITS.house} error={errors.houseNumber} />
                    <Field label="Nr lokalu" value={form.apartment} onChange={(v) => patch({ apartment: v })} maxLength={ADDRESS_LIMITS.house} />
                  </div>
                  {form.stayAbroad && /^\d{2}-\d{3}$/.test(form.postalCode.trim()) && (
                    <p className="mt-2 text-xs text-amber-800">Ten kod pocztowy wygląda na polski. Sprawdź, czy wpisany jest adres za granicą.</p>
                  )}
                </section>

                {payersAllowed(form.institution) && (
                  <section className="rounded-xl border border-slate-200 p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">Płatnicy składek *</h4>
                      <button type="button" onClick={() => setAddOpen(true)} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700"><Plus size={12} /> Dodaj płatnika ręcznie</button>
                    </div>
                    <div className="space-y-2">
                      {form.payers.map((payer) => {
                        const on = form.selectedPayerIds.includes(payer.id);
                        return (
                          <label key={payer.id} className={`flex w-full cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 ${on ? "border-indigo-600 bg-indigo-50" : "border-slate-200"}`}>
                            <input type="checkbox" checked={on} onChange={() => togglePayer(payer.id)} className="mt-1" />
                            <Building2 size={16} className="mt-0.5 text-slate-500" />
                            <span>
                              <span className="block text-sm font-semibold">{payer.company || payer.name}</span>
                              {payer.person && <span className="block text-xs text-slate-700">Płatnik (imię i nazwisko): {payer.person}</span>}
                              <span className="text-[11px] text-slate-500">{payer.type === "2" ? "PESEL" : payer.type === "3" ? "Paszport" : "NIP"} {payer.identifier || "—"} · {payer.hasPue ? "profil PUE" : "bez profilu PUE"}</span>
                            </span>
                          </label>
                        );
                      })}
                      {!form.payers.length && zus.state === "loading" && <p className="text-xs text-slate-500">Pobieranie płatników z ZUS na podstawie numeru PESEL…</p>}
                      {!form.payers.length && zus.state === "failed" && <p className="text-xs text-slate-500">ZUS nie zwrócił płatnika. Dodaj płatnika ręcznie.</p>}
                      {!form.payers.length && zus.state === "needs-cert" && <p className="text-xs text-slate-500">Płatnika pobierzemy z ZUS po wczytaniu certyfikatu. Możesz też dodać go ręcznie.</p>}
                      {zus.message && zus.message !== zus.blocked && <p className="text-xs text-amber-800">{zus.message}</p>}
                      {copyNote && !chosen.length && <p role="status" className="text-xs font-semibold text-amber-800">{copyNote}</p>}
                    </div>
                    {err("payers")}
                    <label className="mt-3 flex items-center gap-2 text-xs text-slate-700">
                      <input type="checkbox" checked={form.doNotSend || allWithoutPue} disabled={allWithoutPue} onChange={(e) => patch({ doNotSend: e.target.checked })} />
                      Nie przesyłaj informacji płatnikowi
                    </label>
                    {withoutPue.length > 0 && (
                      <p className="mt-2 text-xs text-amber-800">
                        {withoutPue.length === 1 ? `Płatnik ${nameOfPayer(withoutPue[0])} nie ma profilu PUE` : `Płatnicy ${withoutPue.map(nameOfPayer).join(", ")} nie mają profilu PUE`} – ZUS nie ma gdzie przesłać zwolnienia. Po wystawieniu potrzebny jest wydruk papierowy.
                      </p>
                    )}
                    {chosen.length > 1 && (
                      <div role="status" className="mt-2 rounded-lg border border-indigo-200 bg-indigo-50 p-2 text-xs text-indigo-900">
                        <p className="font-semibold">Zostanie wystawionych {chosen.length} e-ZLA – osobne dla każdego płatnika, każde z własnym numerem:</p>
                        {chosen.map((p) => <p key={p.id}>• {nameOfPayer(p)} – {p.hasPue && !form.doNotSend ? "elektronicznie (profil PUE)" : "wydruk dla pacjenta"}</p>)}
                      </div>
                    )}
                  </section>
                )}
              </div>

              <div className="space-y-4">
                <section className="rounded-xl border border-slate-200 p-4">
                  <h4 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">Cel zwolnienia *</h4>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => patch({ isCare: false })} className={choice(!form.isCare)}>Własna choroba</button>
                    <button type="button" onClick={() => patch({ isCare: true })} className={choice(form.isCare)}>Opieka (Z-15)</button>
                  </div>
                  {form.isCare && (
                    <div className="mt-3 space-y-2">
                      {family.length > 0 && (
                        <label className="block text-xs font-semibold text-slate-600">Członek rodziny z ZUS *
                          <select value={familyManual ? "manual" : String(family.findIndex((m) => m.name === form.familyName && m.date === form.familyBirth))} onChange={(e) => {
                            const manual = e.target.value === "manual";
                            setFamilyManual(manual);
                            const member = family[Number(e.target.value)];
                            patch({ familyName: member?.name || "", familyBirth: member?.date || "", relationship: relationshipFor(form.relationship, member?.date, form.startDate) });
                          }} className="mt-1 w-full rounded-lg border px-2 py-2 text-sm font-normal">
                            <option value="-1">Wybierz osobę</option>
                            {family.map((member, index) => <option key={`${member.name}-${member.date}`} value={index}>{member.name || "(bez nazwiska)"}, ur. {polishDay(member.date)}</option>)}
                            <option value="manual">Osoby nie ma na liście ZUS – wpisz ręcznie</option>
                          </select>
                        </label>
                      )}
                      {family.length === 0 && <p className="text-[11px] text-slate-500">ZUS nie zwrócił członków rodziny pacjenta – wpisz dane ręcznie.</p>}
                      {(family.length === 0 || familyManual) && (
                        <>
                          <Field label="Imię i nazwisko członka rodziny (opcjonalnie, tylko do dokumentacji)" value={form.familyName} onChange={(v) => patch({ familyName: v })} />
                          <Field label="Data urodzenia *" type="date" value={form.familyBirth} onChange={(v) => patch({ familyBirth: v, relationship: relationshipFor(form.relationship, v, form.startDate) })} error={form.familyBirth ? "" : shownError("familyBirth")} />
                        </>
                      )}
                      <label className="block text-xs font-semibold text-slate-600">Pokrewieństwo (kod ZUS) *
                        <select value={form.relationship} disabled={!form.familyBirth} onChange={(e) => patch({ relationship: e.target.value })} className={`mt-1 w-full rounded-lg border px-2 py-2 text-sm font-normal disabled:bg-slate-100 disabled:text-slate-400 ${errors.relationship || careWarning ? "border-rose-400" : ""}`}>
                          <option value="">{form.familyBirth ? "Wybierz" : "Najpierw wybierz osobę"}</option>
                          {RELATIONSHIPS.map((r) => <option key={r.label} value={r.label}>{r.label} ({r.code})</option>)}
                        </select>
                        {err("relationship")}
                      </label>
                      {careWarning ? <p role="alert" className="text-xs text-rose-700">{careWarning}</p> : null}
                      {!careWarning && /^Dziecko/.test(form.relationship) && form.familyBirth && (
                        <p className="text-[11px] text-slate-500">ZUS nie podaje pokrewieństwa – propozycja z wieku. Sprawdź i w razie potrzeby zmień.</p>
                      )}
                    </div>
                  )}
                </section>

                <section className="rounded-xl border border-slate-200 p-4">
                  <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Okres niezdolności {days > 0 ? `· ${days} dni` : ""}</h4>
                  <p className="mb-1 text-[11px] text-slate-500">Dzień badania (data wizyty): {polishDay(facts.examDate)} · Dzień wystawienia (liczy ZUS): {polishDay(today)}</p>
                  {facts.examDate !== today && (
                    <p role="alert" className="mb-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                      Wystawiasz e-ZLA {polishDay(today)}, a wizyta była {polishDay(facts.examDate)} – ZUS liczy okres od dnia wystawienia.
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Field label="Od *" type="date" value={form.startDate} onChange={(v) => patch({ startDate: v })} error={shownError("startDate")} />
                      <button type="button" onClick={() => patch({ startDate: today })} className={`mt-1 ${quick}`} title="Ustawia datę „Od” na dzień wystawienia (dzisiaj)">Od dnia wystawienia</button>
                    </div>
                    <div>
                      <Field label="Do *" type="date" value={form.endDate} onChange={(v) => patch({ endDate: v })} error={shownError("endDate")} />
                      <div className="mt-1 flex gap-1">
                        {[3, 5, 7].map((n) => <button key={n} type="button" disabled={!form.startDate} title={`${n} dni razem z dniem „Od”`} onClick={() => patch({ endDate: addDays(form.startDate, n - 1) })} className={quick}>{n} dni</button>)}
                      </div>
                    </div>
                  </div>
                  {backdated && !psychiatric && (
                    <p className="mt-2 flex items-start gap-1 text-xs text-amber-800"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> Zwolnienie zaczyna się przed dniem badania: najwyżej 3 dni wstecz (poza psychiatrą przy kodach F), gdy badanie wykazuje, że pacjent był wtedy niezdolny do pracy.</p>
                  )}
                  {mayExplain && (
                    <label className="mt-2 block text-xs font-semibold text-slate-600">Uzasadnienie zwolnienia wstecznego {mustExplain ? "* (wymagane przez ZUS)" : "(opcjonalnie)"}
                      <textarea value={form.reasonInPast} onChange={(e) => patch({ reasonInPast: e.target.value })} rows={2} placeholder={psychiatricPast ? "np. nasilone objawy depresyjne uniemożliwiały wcześniejsze zgłoszenie się do lekarza" : "np. pacjent zgłosił się po dyżurze"} className={`mt-1 w-full rounded-lg border px-2 py-2 text-sm font-normal ${errors.reasonInPast ? "border-rose-400" : ""}`} />
                      {psychiatricPast && <span className="mt-1 block font-normal text-slate-500">Opisz zaburzenie, które ograniczyło zdolność pacjenta do oceny własnego postępowania.</span>}
                      {err("reasonInPast")}
                    </label>
                  )}
                  {twoCertificates && (
                    <p role="status" className="mt-2 flex items-start gap-1 rounded-lg border border-sky-200 bg-sky-50 p-2 text-xs text-sky-900">
                      <AlertTriangle size={14} className="mt-0.5 shrink-0" /> ZUS wystawi dwa zaświadczenia: za okres wsteczny i za dalszy okres. Każde ma własny numer i wydruk i anuluje się je osobno.
                    </p>
                  )}
                  {asksPsychiatrist && (
                    <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                      <p>Dłużej niż 3 dni wstecz od dnia wystawienia może wystawić tylko lekarz psychiatra.</p>
                      <label className="mt-1 flex items-center gap-2 font-semibold">
                        <input type="checkbox" checked={form.psychiatristConfirmed} onChange={(e) => patch({ psychiatristConfirmed: e.target.checked })} />
                        Potwierdzam, że jestem lekarzem psychiatrą
                      </label>
                      {err("psychiatrist")}
                    </div>
                  )}
                </section>

                <section className="rounded-xl border border-slate-200 p-4">
                  <h4 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">Wskazanie lekarskie *</h4>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => patch({ suggestion: "1" })} className={choice(form.suggestion === "1")}>1 — chory powinien leżeć</button>
                    <button type="button" onClick={() => patch({ suggestion: "2" })} className={choice(form.suggestion === "2")}>2 — chory może chodzić</button>
                  </div>
                  <label className="mt-3 flex items-center gap-2 text-xs text-slate-800">
                    <input type="checkbox" checked={form.isHospital} onChange={(e) => patch({ isHospital: e.target.checked, hospitalStart: e.target.checked ? form.hospitalStart : "", hospitalEnd: e.target.checked ? form.hospitalEnd : "" })} />
                    Pobyt w szpitalu (placówka stacjonarna)
                  </label>
                  {form.isHospital && (
                    <>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <Field label="Hospitalizacja od *" type="date" value={form.hospitalStart} onChange={(v) => patch({ hospitalStart: v })} />
                        <Field label="Hospitalizacja do *" type="date" value={form.hospitalEnd} onChange={(v) => patch({ hospitalEnd: v })} />
                      </div>
                      {err("hospital")}
                    </>
                  )}
                  <label className="mt-3 flex items-center gap-2 text-xs text-slate-800">
                    <input type="checkbox" checked={form.zoz} onChange={(e) => patch({ zoz: e.target.checked })} />
                    Pacjent zostaje w ośrodku (ZOZ)
                  </label>
                </section>

                <section className="rounded-xl border border-slate-200 p-4">
                  <IcdField
                    label="Rozpoznanie ICD-10 *"
                    hint={form.icd10 ? `Do ZUS idzie kod główny ${form.icd10}. Numer statystyczny nie jest pokazywany pracodawcy.` : undefined}
                    code={form.icd10}
                    name={form.icdName}
                    diagnoses={visitDiagnosisRows(diagnoses)}
                    importLabel="Pobierz z wizyty"
                    onPick={async (item) => {
                      const root = icdRoot(item.code) || "";
                      // Only the 3-character code goes to ZUS, so the name shown must be the name of that code, not of the subcode.
                      let name = item.name || "";
                      if (root && root !== String(item.code || "").toUpperCase()) {
                        try {
                          const rows = await appointmentHelper.searchIcd10(root);
                          const own = (Array.isArray(rows) ? rows : []).find((row) => String(row.code || "").toUpperCase() === root);
                          if (own?.name) name = own.name;
                        } catch { /* keep the picked name */ }
                      }
                      patch({ icd10: root, icdName: name });
                    }}
                  />
                  {err("icd10")}
                  {hints.map((hint) => (
                    <div key={hint.letter} role="status" className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                      <span>{hint.text}</span>
                      <button type="button" onClick={() => toggleLetter(hint.letter)} className="shrink-0 rounded-lg border border-sky-700 px-2.5 py-1 font-semibold text-sky-800">Zaznacz {hint.letter}</button>
                    </div>
                  ))}
                  <div className="mt-3 space-y-1">
                    {LETTERS.map((item) => (
                      <label key={item.id} className={`flex items-center gap-2 text-xs ${item.id === "B" && male ? "text-slate-400" : "text-slate-700"}`}>
                        <input type="checkbox" checked={form.letters.includes(item.id)} disabled={item.id === "B" && male} onChange={() => toggleLetter(item.id)} />
                        {item.label}
                      </label>
                    ))}
                  </div>
                  {err("letters")}
                </section>
              </div>
            </div>
          )}

          {!result && !failure && overlaps.length > 0 && (
            <div role="alert" className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <p className="font-semibold">Pacjent ma już aktywne e-ZLA na te dni: {overlaps.map((c) => `${[c.series, c.number].filter(Boolean).join(" ") || "bez numeru"} (${polishDay(c.from)}–${polishDay(c.to)})`).join(", ")}.</p>
              <p>Anuluj {overlaps.length > 1 ? "tamte zwolnienia" : "tamto zwolnienie"}{nextDay <= addDays(facts.examDate, 1) ? ` albo wystaw kontynuację od ${polishDay(nextDay)}` : " albo potwierdź wystawienie mimo nakładających się okresów"}.</p>
              <label className="mt-1 flex items-center gap-2 font-semibold">
                <input type="checkbox" checked={overlapOk} onChange={(e) => setOverlapOk(e.target.checked)} />
                Wystawiam mimo nakładających się okresów
              </label>
            </div>
          )}
          {!result && !failure && messages.length > 0 && (
            <div role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              <p className="font-semibold">Uzupełnij:</p>
              {messages.map((message) => <p key={message}>{message}</p>)}
            </div>
          )}
        </div>

        {!result && !failure && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3">
            <button type="button" onClick={onClose} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100">Zamknij</button>
            <ClearFormButton onConfirm={startOver} />
            {!checkOnly && checked && !blockedSend && <p role="status" className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700"><CheckCircle2 size={16} /> Dokument sprawdzony – gotowy do podpisu</p>}
            {checked && overlaps.length > 0 && !overlapOk && <p role="status" className="inline-flex items-center gap-1 text-sm font-semibold text-amber-700"><AlertTriangle size={16} /> Potwierdź nakładające się zwolnienie powyżej</p>}
            <div className="flex gap-2">
              <button type="button" disabled={checking} onClick={runCheck} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-60">{checking ? "Sprawdzam…" : "Sprawdź dokument"}</button>
              {!checkOnly && <button type="button" disabled={!checked || busy || blockedSend} onClick={openSign} className="rounded-lg bg-indigo-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">Podpisz i wyślij do ZUS</button>}
            </div>
          </div>
        )}
      </div>

      <P1SignDialog
        open={signOpen}
        title={checkOnly ? "Sprawdzenie e-ZLA" : "Podpis e-ZLA"}
        actionText={checkOnly ? "Sprawdź (bez wysyłki)" : "Podpisz i wyślij do ZUS"}
        doctorLine={[patient?.doctorName, patient?.pwz ? `PWZ ${patient.pwz}` : ""].filter(Boolean).join(" · ")}
        passwordOnly
        verify={stored}
        offlineText={OFFLINE}
        plainText={checkOnly ? "Dokument zostanie tylko sprawdzony – nic nie zostanie wysłane do ZUS." : "Potwierdź wystawienie. e-ZLA zostanie wysłane do ZUS."}
        onClose={() => !busy && setSignOpen(false)}
        onConfirm={submit}
      />

      {history.open && (
        <EZlaHistoryModal
          patientName={details?.name}
          pesel={pesel}
          clinic={history.clinic}
          zus={history.zus}
          error={history.error}
          busy={history.busy}
          onClose={() => setHistory((prev) => ({ ...prev, open: false }))}
          onDuplicate={duplicate}
          onCancel={setCancelling}
        />
      )}

      <CancelDocumentDialog
        document={cancelling}
        // Cancelled from this window's own result: that screen turns into the cancel result.
        keepsResult={(doc) => !history.open && results.some((row) => row.id === doc.id)}
        patientName={details?.name}
        onClose={() => setCancelling(null)}
        onCancelled={(doc) => {
          pastAsked.current = false;
          setPast(null);
          setResults((prev) => prev.map((row) => (row.id === doc?.id ? doc : row)));
          onDocumentsChanged?.(doc);
          if (history.open) loadHistory();
        }}
      />

      {addOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-4 shadow-xl">
            <h4 className="font-bold">Nowy płatnik</h4>
            <div className="mt-3 space-y-2">
              <Field label="Nazwa *" value={newPayer.name} onChange={(v) => setNewPayer((p) => ({ ...p, name: v }))} />
              <label className="block text-xs font-semibold text-slate-600">Identyfikator
                <select value={newPayer.type} onChange={(e) => setNewPayer((p) => ({ ...p, type: e.target.value }))} className="mt-1 w-full rounded-lg border px-2 py-2 text-sm font-normal">
                  <option value="1">NIP (10 cyfr)</option>
                  <option value="2">PESEL (11 cyfr)</option>
                  <option value="3">Paszport</option>
                </select>
              </label>
              <Field label={`${newPayer.type === "2" ? "PESEL" : newPayer.type === "3" ? "Paszport" : "NIP"} *`} value={newPayer.nip} onChange={(v) => setNewPayer((p) => ({ ...p, nip: v }))} error={identifierError} />
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={newPayer.hasPue} onChange={(e) => setNewPayer((p) => ({ ...p, hasPue: e.target.checked }))} /> Płatnik ma profil PUE</label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setAddOpen(false)} className="rounded-lg px-3 py-2 text-sm">Anuluj</button>
              <button type="button" onClick={addPayer} className="rounded-lg bg-indigo-700 px-3 py-2 text-sm font-semibold text-white">Dodaj</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function Field({ label, value, onChange, type = "text", placeholder, className = "", error = "", maxLength }) {
  return (
    <label className={`block text-xs font-semibold text-slate-600 ${className}`}>
      {label}
      <input type={type} value={value} placeholder={placeholder} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} className={`mt-1 w-full rounded-lg border px-2 py-2 text-sm font-normal text-slate-900 ${error ? "border-rose-400" : ""}`} />
      {error ? <span className="mt-1 block font-normal text-rose-700">{error}</span> : null}
    </label>
  );
}

/**
 * A doctor first loads the ZUS certificate from the flash drive (file + password); only then does ZUS answer.
 * The certificate is removed again when the window closes or the document is sent. A certificate uploaded
 * once in "Moje konto" needs no file here: only the password, at each signature.
 */
const EZlaIssueModal = (props) => {
  const { open, onClose } = props;
  const [required, setRequired] = useState(null);
  const [ready, setReady] = useState(false);
  const [stored, setStored] = useState(false);
  const [gateOpen, setGateOpen] = useState(false);
  const pending = useRef(null);

  useEffect(() => {
    if (!open) {
      setReady(false);
      setGateOpen(false);
      return undefined;
    }
    let cancelled = false;
    // The licence limit is checked as the module opens, so nobody fills in a whole form that cannot be sent.
    apiCaller("GET", "/api/ehealth/me/license-status?service=ezla").then((res) => {
      if (!cancelled && res?.data?.data?.allowed === false) {
        toast.error(res.data.data.message || "Limit licencji e-ZLA wyczerpany.", { duration: 12000 });
        onClose?.();
      }
    }).catch(() => {});
    Promise.all([signingRequired(), signingStored()]).then(([value, isStored]) => {
      if (cancelled) return;
      setRequired(value);
      setStored(isStored);
      // A stored certificate is already with Medfile, so nothing has to be loaded before the form works.
      if (!value || isStored) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const close = () => {
    if (required && ready && !stored) endZusSession();
    setReady(false);
    onClose?.();
  };

  if (!open || required === null) return null;
  const doctorLine = [props.patient?.doctorName, props.patient?.pwz ? `PWZ ${props.patient.pwz}` : ""].filter(Boolean).join(" · ");
  const zusMissing = required !== false && !ready;
  // The form is open without a certificate: ask for it only when ZUS is needed.
  const requestZus = () => new Promise((resolve, reject) => {
    pending.current = { resolve, reject };
    setGateOpen(true);
  });
  return (
    <>
      <EZlaIssueModalInner {...props} onClose={close} zusMissing={zusMissing} requestZus={requestZus} stored={stored} />
      {gateOpen && (
        <ZusCertificateGate
          doctorLine={doctorLine}
          onClose={() => {
            setGateOpen(false);
            pending.current?.reject(new Error("Aby wysłać e-ZLA, wczytaj certyfikat ZUS."));
          }}
          onReady={() => {
            setReady(true);
            setGateOpen(false);
            pending.current?.resolve();
          }}
        />
      )}
    </>
  );
};

export default EZlaIssueModal;
