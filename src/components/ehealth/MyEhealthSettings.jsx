import appConfirm from "./appConfirm";
import SecretInput from "./SecretInput";
import ehealthHelper from "../../helpers/ehealthHelper";
import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import ehealthAdminHelper from "../../helpers/ehealthAdminHelper";
import { readCertificateFile, resetSigningStatus } from "./ehealthSigning";
import EwusAccountForm from "./EwusAccountForm";

const inp = "w-full p-2 border border-gray-300 rounded-lg text-sm disabled:bg-gray-100 disabled:text-gray-400";
const errText = (err) => err?.response?.data?.error?.message || err?.response?.data?.message || err?.message || "Nie udało się wykonać operacji – serwer nie podał przyczyny. Spróbuj ponownie.";
const ROLE_LABEL = { LEK: "Lekarz", LEKD: "Lekarz dentysta", PIEL: "Pielęgniarka / położna", FIZJO: "Fizjoterapeuta" };

function Badge({ tone, children }) {
  const cls = { red: "bg-rose-50 text-rose-700", green: "bg-emerald-50 text-emerald-700", yellow: "bg-amber-50 text-amber-800", grey: "bg-gray-100 text-gray-600" }[tone] || "bg-gray-100 text-gray-600";
  return <span className={`ml-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>{children}</span>;
}

function Card({ title, hint, children }) {
  return (
    <div className="grid gap-4 rounded-lg border border-gray-100 p-4 md:grid-cols-3">
      <div>
        <p className="text-sm font-semibold text-gray-800">{title}</p>
        {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
      </div>
      <div className="md:col-span-2 space-y-3">{children}</div>
    </div>
  );
}

/**
 * "Moje ustawienia e-Zdrowie": what a staff member sets up about themselves. Professional data is read-only
 * (the administrator changes it). Passwords, keys and the certificate file are never shown again.
 */
/**
 * The signed-in person's own e-Zdrowie settings (readiness, ZUS certificate, eWUŚ, prescriptions for themselves, defaults).
 * `embedded`: shown as a tab of the account page, which already has the personal data tab.
 */
const day = (value) => (value ? new Date(value).toLocaleDateString("pl-PL", { timeZone: "Europe/Warsaw", day: "2-digit", month: "2-digit", year: "numeric" }) : "—");
const moment = (value) => (value ? new Date(value).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

/** "Gotowość": the real state of the uploaded certificate. */
function CertificateStatus({ zus, onOpen }) {
  const cert = zus.stored ? zus.cert : null;
  const tone = !cert ? "grey" : cert.state === "expired" ? "red" : cert.state === "expiring" ? "yellow" : "green";
  const rows = cert
    ? [
        ["Wystawiony dla", cert.owner || "—"],
        ["Ważny do", `${day(cert.validTo)}${cert.daysLeft >= 0 ? ` (jeszcze ${cert.daysLeft} dni)` : ""}`],
        ["Hasło", cert.lockedUntil ? `zablokowane do ${moment(cert.lockedUntil)}` : cert.passwordVerifiedAt ? `ostatnio potwierdzone ${moment(cert.passwordVerifiedAt)}` : "jeszcze niepotwierdzone przy podpisie"],
      ]
    : [];
  return (
    <div className="rounded-lg border border-gray-200 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-gray-900">Certyfikat ZUS <Badge tone={tone}>{!cert ? "nie wgrany" : cert.state === "expired" ? "wygasł" : cert.state === "expiring" ? "wygasa" : "ważny"}</Badge></p>
        <button type="button" onClick={onOpen} className="rounded-lg border border-teal-700 px-2.5 py-1 text-xs font-semibold text-teal-800">Otwórz</button>
      </div>
      {cert ? (
        <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-3">
          {rows.map(([label, value]) => (
            <div key={label}><dt className="text-xs text-gray-500">{label}</dt><dd className="font-medium text-gray-800">{value}</dd></div>
          ))}
        </dl>
      ) : (
        <p className="mt-1 text-xs text-gray-600">Bez wgranego certyfikatu plik i hasło podajesz przy podpisie.</p>
      )}
      <p className="mt-2 text-xs text-gray-500">Hasło nie jest zapisywane w postaci jawnej – CM7Med trzyma tylko jego zabezpieczony skrót, służący do sprawdzenia hasła przy podpisie.</p>
    </div>
  );
}

/** Which e-health environment is connected and whether documents really leave the clinic. */
function EnvironmentStatus() {
  const [runtime, setRuntime] = useState(null);
  useEffect(() => {
    ehealthHelper.runtime().then((res) => setRuntime(res?.data || null)).catch(() => setRuntime(null));
  }, []);
  if (!runtime) return null;
  const production = /prod/i.test(String(runtime.environment || ""));
  return (
    <div className="rounded-lg border border-gray-200 p-3 text-sm">
      <p className="font-semibold text-gray-900">
        Środowisko: {production ? "produkcyjne" : "testowe"} <Badge tone={runtime.liveSendEnabled ? "green" : "yellow"}>{runtime.liveSendEnabled ? "wystawianie na żywo włączone" : "wystawianie na żywo wyłączone"}</Badge>
      </p>
      <p className="mt-1 text-xs text-gray-600">
        {runtime.liveSendEnabled
          ? `Po podpisie dokumenty są wysyłane do ${production ? "P1 i ZUS" : "testowych systemów P1 i ZUS"}.`
          : "Dokumenty są tylko sprawdzane. Nic nie jest wysyłane do P1 ani ZUS."}
        {" "}Przełącznik zmienia wyłącznie administrator (Integracje e-Zdrowie).
      </p>
      <p className="mt-1 text-xs text-gray-500">Przejście na produkcję to osobne dane dostępowe Medfile, produkcyjne certyfikaty TLS i WSS z CeZ oraz dane rejestrowe placówki. Test i produkcja mają osobne adresy i dane.</p>
    </div>
  );
}

export default function MyEhealthSettings({ embedded = false, onOpenData, only = null }) {
  const [p, setP] = useState(null);
  const [tab, setTab] = useState(only || "ready");
  const [busy, setBusy] = useState(false);
  const [pa, setPa] = useState(null);
  // What is wrong in the address form: every problem at once, each field marked in red.
  const [paErr, setPaErr] = useState({});
  const paProblems = (a) => {
    const found = {};
    if (!String(a.street || "").trim()) found.street = "Podaj ulicę.";
    if (!String(a.house || "").trim()) found.house = "Podaj numer domu.";
    if (!/^\d{2}-\d{3}$/.test(String(a.zip || "").trim())) found.zip = "Kod pocztowy: 00-000.";
    if (!String(a.city || "").trim()) found.city = "Podaj miejscowość.";
    if (!/^(\+?48)?\d{9}$/.test(String(a.phone || "").replace(/[\s-]/g, ""))) found.phone = "Telefon: +48 i 9 cyfr.";
    return found;
  };
  const savePa = () => {
    const found = paProblems(pa);
    setPaErr(found);
    if (Object.keys(found).length) return;
    run(() => ehealthAdminHelper.putMyPaAddress(pa), "Zapisano adres.");
  };
  const [zusFile, setZusFile] = useState(null);
  const [zusPin, setZusPin] = useState("");
  const [actionPin, setActionPin] = useState("");
  const [workplace, setWorkplace] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [changeOpen, setChangeOpen] = useState(false);
  const [changeText, setChangeText] = useState("");
  const fileRef = useRef(null);

  const load = async () => {
    try {
      const res = await ehealthAdminHelper.getMyProfile();
      setP(res?.data || null);
      setPa(res?.data?.pa?.address || null);
    } catch (err) {
      toast.error(errText(err));
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (!p) return <div className="p-6 text-sm text-gray-500">Wczytywanie…</div>;

  const todo = p.readiness.filter((r) => !r.ready).length;
  const cert = p.zus.cert;
  const certTone = !cert ? "red" : cert.state === "expiring" || cert.state === "expired" ? "yellow" : "green";
  const certText = !cert ? "brak" : cert.state === "expired" ? "wygasł" : cert.state === "expiring" ? "wygasa" : p.zus.stored ? "wgrany" : "sprawdzony";
  const paTone = !p.pa.allowed ? "grey" : p.pa.filled ? "green" : "yellow";
  const paText = !p.pa.allowed ? "wyłączone" : p.pa.filled ? "włączone" : "uzupełnij";
  // "działa" only after NFZ accepted a login with the saved data.
  const ewusLogin = p.ewus.perDoctor ? p.ewus.lastLogin?.ok : undefined;
  const ewusTone = !p.ewus.enabled ? "grey" : !p.ewus.perDoctor || ewusLogin === true ? "green" : ewusLogin === false || !p.ewus.configured ? "red" : "yellow";
  const ewusText = !p.ewus.enabled ? "wyłączone" : !p.ewus.perDoctor || ewusLogin === true ? "działa" : ewusLogin === false ? "błąd logowania" : p.ewus.configured ? "niesprawdzone" : "brak";

  const tabs = [
    { id: "ready", label: "Gotowość", badge: <Badge tone={todo ? "yellow" : "green"}>{todo ? `${todo} do zrobienia` : "gotowe"}</Badge> },
    { id: "mydata", label: "Moje dane" },
    ...(p.zus.applicable ? [{ id: "zus", label: "Certyfikat ZUS", badge: <Badge tone={certTone}>{certText}</Badge> }] : []),
    { id: "ewus", label: "eWUŚ", badge: <Badge tone={ewusTone}>{ewusText}</Badge> },
    ...(p.pa.applicable ? [{ id: "pa", label: "Recepty dla siebie i rodziny", badge: <Badge tone={paTone}>{paText}</Badge> }] : []),
    { id: "defaults", label: "Domyślne" },
  ];

  const run = async (fn, ok) => {
    try {
      setBusy(true);
      const res = await fn();
      if (res?.success === false) throw new Error(res?.error?.message || "Błąd");
      if (res?.data) {
        setP(res.data);
        setPa(res.data.pa?.address || pa);
      }
      if (ok) toast.success(ok);
      return res;
    } catch (err) {
      toast.error(errText(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const resetUpload = () => {
    setZusPin("");
    setZusFile(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  // Upload once: the file and its password go to Medfile and stay there; from now on only the password per document.
  const uploadZus = async () => {
    try {
      const certificate = await readCertificateFile(zusFile);
      if (!zusPin) throw new Error("Wpisz hasło do certyfikatu.");
      const res = await run(() => ehealthAdminHelper.uploadMyZusCertificate({ certificate, pin: zusPin }), "Certyfikat wgrany i sprawdzony w ZUS. Przy dokumentach wystarczy teraz hasło.");
      if (res) {
        resetUpload();
        setReplacing(false);
        resetSigningStatus();
        if (res.warning) toast.warning(res.warning);
      }
    } catch (err) {
      toast.error(errText(err));
    }
  };

  const refreshZus = async () => {
    if (!actionPin) return toast.error("Wpisz hasło do certyfikatu.");
    const res = await run(() => ehealthAdminHelper.refreshMyZus(actionPin), "Dane z ZUS odświeżone.");
    if (res) setActionPin("");
  };

  const removeZus = async () => {
    if (!actionPin) return toast.error("Wpisz hasło do certyfikatu, aby go usunąć.");
    if (!(await appConfirm("Usunąć certyfikat? Do czasu wgrania nowego e-ZLA i podpis e-skierowań będą zablokowane.", { confirmLabel: "Usuń" }))) return;
    const res = await run(() => ehealthAdminHelper.deleteMyZusCertificate(actionPin), "Certyfikat usunięty.");
    if (res) {
      setActionPin("");
      resetSigningStatus();
    }
  };

  const mfaBadge = p.medfile.hasPractitioner ? <Badge tone="green">Aktywne w P1</Badge> : <Badge tone="yellow">Niewysłane</Badge>;

  return (
    <div className={embedded ? "space-y-4" : "mx-auto max-w-5xl p-4 md:p-6 space-y-4"}>
      <div className={embedded ? "hidden" : "flex flex-wrap items-center justify-between gap-2"}>
        <h1 className="text-xl font-bold text-gray-900">Moje ustawienia e-Zdrowie</h1>
        <div className="text-sm text-gray-700">{p.fullName}{mfaBadge}</div>
      </div>

      <div className={only ? "hidden" : "flex flex-wrap gap-1 border-b border-gray-200"}>
        {tabs.filter((t) => !(embedded && t.id === "mydata")).map((t) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px ${tab === t.id ? "border-teal-700 text-teal-800" : "border-transparent text-gray-600 hover:text-gray-900"}`}>
            {t.label}{t.badge}
          </button>
        ))}
      </div>

      {tab === "ready" && (
        <div className="space-y-4">
          <Card title="Twoje konto" hint="Dane zawodowe ustawia administrator.">
            <p className="text-sm text-gray-800"><b>{p.fullName}</b> · {ROLE_LABEL[p.role] || p.role} · PWZ {p.pwz || "—"}</p>
          </Card>
          {p.doctorLike && <CertificateStatus zus={p.zus} onOpen={() => setTab("zus")} />}
          <EnvironmentStatus />
          {p.readiness.length === 0 ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Administrator nie włączył Ci jeszcze żadnej usługi e-Zdrowie.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-gray-100">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-600"><tr><th className="px-3 py-2 text-left">Usługa</th><th className="px-3 py-2 text-left">Stan</th><th className="px-3 py-2 text-left">Co zrobić</th><th className="px-3 py-2" /></tr></thead>
                <tbody>
                  {p.readiness.map((r) => (
                    <tr key={r.service} className="border-t border-gray-100">
                      <td className="px-3 py-2 font-medium">{r.label}</td>
                      <td className="px-3 py-2">{!r.ready ? <Badge tone="red">do uzupełnienia</Badge> : r.warn ? <Badge tone="yellow">certyfikat wygasa</Badge> : <Badge tone="green">gotowe</Badge>}</td>
                      <td className="px-3 py-2 text-gray-600">{r.todo || "—"}</td>
                      <td className="px-3 py-2 text-right"><button type="button" onClick={() => (embedded && r.tab === "mydata" && onOpenData ? onOpenData() : setTab(r.tab))} className="rounded-lg border border-teal-700 px-2.5 py-1 text-xs font-semibold text-teal-800">Ustaw</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === "mydata" && (
        <div className="space-y-3">
          <Card title="Dane zawodowe" hint="Tylko do odczytu. Zmienia je administrator.">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm md:grid-cols-2">
              <div><dt className="text-xs text-gray-500">Imię i nazwisko</dt><dd className="font-medium">{p.fullName}</dd></div>
              <div><dt className="text-xs text-gray-500">Numer prawa wykonywania zawodu</dt><dd className="font-medium">{p.pwz || "—"}</dd></div>
              {p.doctorLike ? (
                <div className="md:col-span-2"><dt className="text-xs text-gray-500">Specjalizacje</dt><dd className="font-medium">{p.noSpecialization ? "Bez specjalizacji" : p.specialties.map((s) => `${s.code} ${s.display}`).join("; ") || "—"}</dd></div>
              ) : (
                <div><dt className="text-xs text-gray-500">Uprawnienia do recept</dt><dd className="font-medium">{{ none: "brak", "on-order": "na zlecenie lekarza", independent: "samodzielnie" }[p.prescribingRights] || p.prescribingRights}</dd></div>
              )}
              <div className="md:col-span-2"><dt className="text-xs text-gray-500">Komórki, w których pracuję</dt><dd className="font-medium">{p.cellsAssigned ? p.cells.map((c) => `${c.code} ${c.name}`).join("; ") : "wszystkie aktywne komórki (nie przypisano)"}</dd></div>
              <div className="md:col-span-2"><dt className="text-xs text-gray-500">Usługi</dt><dd className="flex flex-wrap gap-1.5">{p.services.map((s) => <Badge key={s.service} tone={s.enabled ? "green" : "grey"}>{s.label}</Badge>)}</dd></div>
            </dl>
            <p className="text-xs text-gray-500">Jeśli coś się nie zgadza, zgłoś zmianę — administrator dostanie e-mail.</p>
            {!changeOpen ? (
              <button type="button" onClick={() => setChangeOpen(true)} className="rounded-lg border border-teal-700 px-3 py-1.5 text-sm font-semibold text-teal-800">Zgłoś zmianę danych</button>
            ) : (
              <div className="space-y-2">
                <label className="block text-xs text-gray-600">Co zmienić
                  <textarea className={inp} rows={3} maxLength={2000} value={changeText} onChange={(e) => setChangeText(e.target.value)} placeholder="np. dodać specjalizację, poprawić numer PWZ" />
                  <span className={`mt-1 block text-[11px] ${changeText.trim().length < 5 ? "text-amber-700" : "text-gray-400"}`}>{changeText.trim().length < 5 ? "Opisz zmianę – co najmniej 5 znaków." : `${changeText.trim().length}/2000`}</span>
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy || changeText.trim().length < 5}
                    onClick={async () => {
                      try {
                        setBusy(true);
                        await ehealthAdminHelper.sendMyChangeRequest(changeText.trim());
                        toast.success("Wysłano do administratora.");
                        setChangeOpen(false);
                        setChangeText("");
                      } catch (err) {
                        toast.error(errText(err));
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                  >Wyślij zgłoszenie</button>
                  <button type="button" onClick={() => setChangeOpen(false)} className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700">Anuluj</button>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "zus" && (
        <div className="space-y-3">
          {(cert?.state === "expired" || cert?.state === "expiring") && (
            <p role="alert" className={`rounded-lg border p-3 text-sm font-semibold ${cert.state === "expired" ? "border-rose-300 bg-rose-50 text-rose-800" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
              {cert.message}{cert.state === "expired" ? " Wystawianie dokumentów jest zablokowane." : ""}
            </p>
          )}
          <Card
            title="Certyfikat ZUS"
            hint="Wgrywasz go raz. Plik i hasło trafiają do Medfile i tam zostają — CM7Med nie przechowuje pliku certyfikatu, a hasło tylko w postaci zabezpieczonego skrótu (nie da się go odczytać). Potem przy każdym podpisie i anulowaniu (e-recepta, e-skierowanie, e-ZLA) wpisujesz tylko hasło."
          >
            {p.zus.stored && !replacing ? (
              <>
                <p className="text-sm text-gray-800">
                  <Badge tone={cert?.state === "expired" ? "red" : cert?.state === "expiring" ? "yellow" : "green"}>
                    {cert?.state === "expired" ? "wygasł" : cert?.state === "expiring" ? `wygasa za ${cert.daysLeft} dni` : "wgrany"}
                  </Badge>
                  <span className="ml-2">Wystawiony dla: <b>{cert?.owner || "—"}</b> · ważny do: <b>{cert?.validTo ? new Date(cert.validTo).toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—"}</b></span>
                </p>
                <SecretInput  className={inp} placeholder="Hasło do certyfikatu (do odświeżenia lub usunięcia)" value={actionPin} onChange={(secret) => setActionPin(secret)} />
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={refreshZus} className="rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Pracuję…" : "Odśwież dane z ZUS"}</button>
                  <button type="button" disabled={busy} onClick={() => setReplacing(true)} className="rounded-lg border border-teal-700 px-3 py-1.5 text-sm font-semibold text-teal-800">Wymień certyfikat</button>
                  <button type="button" disabled={busy} onClick={removeZus} className="rounded-lg border border-rose-300 px-3 py-1.5 text-sm font-semibold text-rose-700">Usuń certyfikat</button>
                </div>
              </>
            ) : (
              <>
                <input ref={fileRef} type="file" accept=".p12,.pfx" onChange={(e) => setZusFile(e.target.files?.[0] || null)} className="block w-full text-sm" />
                <SecretInput  className={inp} placeholder="Hasło do certyfikatu" value={zusPin} onChange={(secret) => setZusPin(secret)} />
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy || !zusFile || !zusPin} onClick={uploadZus} className="rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
                    {busy ? "Wgrywam i sprawdzam…" : "Wgraj i sprawdź w ZUS"}
                  </button>
                  {replacing && <button type="button" onClick={() => { setReplacing(false); resetUpload(); }} className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700">Anuluj</button>}
                </div>
                <p className="text-xs text-gray-500">Plik .p12 / .pfx musi należeć do Ciebie (numer PESEL w certyfikacie jest porównywany z Twoim kontem). Zapamiętaj hasło — bez niego nie podpiszesz dokumentu.</p>
              </>
            )}
          </Card>
          {p.zus.compare && (
            <Card title="Dane w ZUS" hint="ZUS porównuje dane z rozróżnieniem wielkości liter. Różnicę zgłoś administratorowi.">
              <table className="min-w-full text-sm">
                <thead className="text-xs text-gray-600"><tr><th className="py-1 text-left">Pole</th><th className="py-1 text-left">W CM7Med</th><th className="py-1 text-left">W ZUS</th><th /></tr></thead>
                <tbody>
                  {p.zus.compare.rows.map((r) => (
                    <tr key={r.field} className="border-t border-gray-100">
                      <td className="py-1.5 font-medium">{r.field}</td><td className="py-1.5">{r.cm7}</td><td className="py-1.5">{r.zus}</td>
                      <td className="py-1.5">{r.same ? null : <Badge tone="yellow">Różnica</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          <Card title="Miejsce wystawiania e-zwolnień" hint="Lista pochodzi z ZUS. Wybierz miejsce, w którym wystawiasz e-ZLA.">
            {p.zus.workplaces.length === 0 ? (
              <p className="text-sm text-gray-600">{p.zus.stored ? "Wpisz hasło powyżej i kliknij „Odśwież dane z ZUS”, aby pobrać listę miejsc." : "Najpierw wgraj certyfikat ZUS (powyżej)."}</p>
            ) : (
              <>
                <select className={inp} value={workplace || p.zus.workplaceId} onChange={(e) => setWorkplace(e.target.value)}>
                  <option value="">— wybierz —</option>
                  {p.zus.workplaces.map((w) => <option key={w.id} value={w.id}>{w.name} — {w.address} (NIP {w.nip})</option>)}
                </select>
                <button
                  type="button"
                  disabled={busy || !(workplace || p.zus.workplaceId)}
                  onClick={async () => {
                    const res = await run(() => ehealthAdminHelper.putMyZlaWorkplace(workplace || p.zus.workplaceId), "Zapisano miejsce wystawiania.");
                    if (res) setWorkplace("");
                  }}
                  className="rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                >Zapisz</button>
                {p.zus.workplaceId ? (
                  <p className="text-sm text-gray-700">Zapisane miejsce: <b>{p.zus.workplaces.find((w) => w.id === p.zus.workplaceId)?.name}</b> — {p.zus.workplaces.find((w) => w.id === p.zus.workplaceId)?.address}</p>
                ) : (
                  <p role="alert" className="text-sm font-semibold text-amber-800">Nie wybrano miejsca – bez niego nie można wystawić e-ZLA.</p>
                )}
              </>
            )}
          </Card>
        </div>
      )}

      {tab === "ewus" && (
        <Card title="eWUŚ — moje konto NFZ" hint="Konto eWUŚ jest osobiste: regulamin zabrania przekazywania loginu i hasła innym osobom. Konto zakłada administrator eWUŚ placówki w Portalu Świadczeniodawcy NFZ.">
          {p.ewus.enabled ? (
            <EwusAccountForm scope="me" onSaved={load} />
          ) : (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              eWUŚ jest wyłączony dla tego konta, więc nie można dodać konta eWUŚ. Włącza go administrator w karcie konta (Dostęp do usług).
            </p>
          )}
        </Card>
      )}

      {tab === "pa" && pa && (
        <Card title="Recepty dla siebie i rodziny" hint="Na takiej recepcie Twój adres i telefon zastępują dane placówki.">
          {!p.pa.allowed && (
            <p className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">Wyłączone przez administratora. Gdy administrator włączy tę opcję, uzupełnisz tu adres i telefon.</p>
          )}
          <fieldset disabled={!p.pa.allowed || busy} className={`grid grid-cols-6 gap-2 ${p.pa.allowed ? "" : "opacity-50"}`}>
            <input className={`${inp} col-span-6 sm:col-span-3${paErr.street ? " !border-red-500 bg-red-50/40" : ""}`} placeholder="Ulica" title={paErr.street || ""} value={pa.street} onChange={(e) => setPa({ ...pa, street: e.target.value })} />
            <input className={`${inp} col-span-3 sm:col-span-1${paErr.house ? " !border-red-500 bg-red-50/40" : ""}`} placeholder="Nr domu" title={paErr.house || ""} value={pa.house} onChange={(e) => setPa({ ...pa, house: e.target.value })} />
            <input className={`${inp} col-span-3 sm:col-span-2`} placeholder="Lokal" value={pa.unit} onChange={(e) => setPa({ ...pa, unit: e.target.value })} />
            <input className={`${inp} col-span-2${paErr.zip ? " !border-red-500 bg-red-50/40" : ""}`} placeholder="00-000" title={paErr.zip || ""} value={pa.zip} onChange={(e) => setPa({ ...pa, zip: e.target.value })} />
            <input className={`${inp} col-span-4${paErr.city ? " !border-red-500 bg-red-50/40" : ""}`} placeholder="Miejscowość" title={paErr.city || ""} value={pa.city} onChange={(e) => setPa({ ...pa, city: e.target.value })} />
            <input className={`${inp} col-span-6${paErr.phone ? " !border-red-500 bg-red-50/40" : ""}`} placeholder="Telefon (+48 i 9 cyfr)" title={paErr.phone || ""} value={pa.phone} onChange={(e) => setPa({ ...pa, phone: e.target.value })} />
          </fieldset>
          {Object.keys(paErr).length > 0 && (
            <ul role="alert" className="list-disc pl-5 text-xs font-semibold text-rose-700">{Object.values(paErr).map((message) => <li key={message}>{message}</li>)}</ul>
          )}
          <button type="button" disabled={!p.pa.allowed || busy} onClick={savePa} className="rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Zapisz</button>
        </Card>
      )}

      {tab === "defaults" && (
        <Card title="Domyślna komórka" hint="Używana, gdy wizyta nie ma komórki. Przy dokumencie można ją zmienić.">
          {p.cells.length === 0 ? (
            <p className="text-sm text-gray-600">Brak komórek na liście. Dodaje je administrator.</p>
          ) : (
            <select className={inp} value={p.defaultCellId} onChange={(e) => run(() => ehealthAdminHelper.putMyDefaultCell(e.target.value), "Zapisano komórkę domyślną.")}>
              {p.cells.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
            </select>
          )}
        </Card>
      )}
    </div>
  );
}
