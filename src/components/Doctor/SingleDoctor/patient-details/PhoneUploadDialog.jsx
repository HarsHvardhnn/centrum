import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "react-qr-code";
import { toast } from "sonner";
import { Copy, ExternalLink, Loader2, Mail, MessageSquare, Smartphone, X, CheckCircle2 } from "lucide-react";
import { apiCaller } from "../../../../utils/axiosInstance";

/**
 * Doctor's screen for sending documents of ONE visit from a phone or tablet: pick where the PIN goes (SMS or e-mail),
 * scan the QR code, enter the PIN on the phone. The PIN is never shown here.
 */
export default function PhoneUploadDialog({ appointmentId, onClose, onChanged }) {
  const [channel, setChannel] = useState("sms");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [session, setSession] = useState(null); // { sessionId, url, expiresAt, channel, sentTo }
  const [state, setState] = useState({ connected: false, uploads: [], status: "active" });
  const [secondsLeft, setSecondsLeft] = useState(0);
  const seenUploads = useRef(0);

  const start = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await apiCaller("POST", "/api/visit-upload/sessions", { appointmentId, channel });
      const data = response.data.data;
      seenUploads.current = 0;
      setState({ connected: false, uploads: [], status: "active" });
      setSession(data);
    } catch (err) {
      setError(err.response?.data?.message || "Nie udało się utworzyć kodu QR.");
    } finally {
      setBusy(false);
    }
  };

  // Phone connected? What arrived?
  useEffect(() => {
    if (!session) return undefined;
    let alive = true;
    const poll = async () => {
      try {
        const response = await apiCaller("GET", `/api/visit-upload/sessions/${session.sessionId}`);
        if (!alive) return;
        const data = response.data.data;
        setState(data);
        if (data.uploads.length !== seenUploads.current) {
          seenUploads.current = data.uploads.length;
          onChanged?.();
        }
      } catch {
        /* the next poll tries again */
      }
    };
    poll();
    const timer = setInterval(poll, 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [session]); // eslint-disable-line react-hooks/exhaustive-deps

  const expiresAt = state.expiresAt || session?.expiresAt;
  useEffect(() => {
    if (!expiresAt) return undefined;
    const tick = () => setSecondsLeft(Math.max(0, Math.round((new Date(expiresAt).getTime() - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  const finish = useCallback(async () => {
    if (session) {
      try {
        await apiCaller("POST", `/api/visit-upload/sessions/${session.sessionId}/end`, { end: true });
      } catch {
        /* it expires by itself */
      }
    }
    onChanged?.();
    onClose?.();
  }, [session, onChanged, onClose]);

  const inactive = session && (state.status !== "active" || secondsLeft === 0);
  const clock = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl w-full max-w-md shadow-xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between p-5 border-b">
          <div>
            <h3 className="font-bold text-slate-900 flex items-center gap-2"><Smartphone size={18} /> Prześlij z telefonu</h3>
            <p className="text-xs text-slate-500 mt-0.5">Dokumenty trafią do tej wizyty, bez udziału recepcji.</p>
          </div>
          <button type="button" onClick={finish} className="p-1 text-slate-500 hover:text-slate-800" aria-label="Zamknij"><X size={18} /></button>
        </div>

        {!session && (
          <div className="p-5 space-y-4">
            <p className="text-sm text-slate-700">Gdzie wysłać kod PIN? Zeskanujesz kod QR telefonem lub tabletem i wpiszesz ten PIN.</p>
            <div className="grid grid-cols-2 gap-3">
              {[
                { id: "sms", label: "SMS", hint: "na mój numer", Icon: MessageSquare },
                { id: "email", label: "E-mail", hint: "na mój adres", Icon: Mail },
              ].map(({ id, label, hint, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setChannel(id)}
                  className={`flex flex-col items-center gap-1 py-4 rounded-lg border-2 ${channel === id ? "border-teal-600 bg-teal-50 text-teal-800" : "border-slate-200 text-slate-700"}`}
                >
                  <Icon size={20} />
                  <span className="font-semibold">{label}</span>
                  <span className="text-xs">{hint}</span>
                </button>
              ))}
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button type="button" onClick={start} disabled={busy} className="w-full py-2.5 rounded-lg bg-teal-600 text-white font-semibold disabled:opacity-50">
              {busy ? "Wysyłanie kodu PIN..." : "Pokaż kod QR i wyślij PIN"}
            </button>
          </div>
        )}

        {session && (
          <div className="p-5 space-y-4">
            {!inactive ? (
              <>
                <div className="flex justify-center p-3 bg-white border rounded-lg">
                  <QRCode value={session.url} size={200} />
                </div>
                <div className="text-sm text-slate-700 space-y-1 text-center">
                  <p>1. Zeskanuj kod QR telefonem lub tabletem.</p>
                  <p>2. Wpisz PIN wysłany {session.channel === "sms" ? "SMS-em na numer" : "e-mailem na adres"} <strong>{session.sentTo}</strong>.</p>
                  <p className="text-xs text-slate-500">{state.connected ? "Czas na wysyłanie dokumentów" : "Kod ważny jeszcze"}: {clock}</p>
                </div>
                <p className={`text-sm text-center font-medium ${state.connected ? "text-teal-700" : "text-slate-500"}`}>
                  {state.connected ? <span className="inline-flex items-center gap-1"><CheckCircle2 size={16} /> Telefon połączony — możesz wysyłać dokumenty</span> : <span className="inline-flex items-center gap-1"><Loader2 size={14} className="animate-spin" /> Czekam na połączenie telefonu...</span>}
                </p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => { navigator.clipboard?.writeText(session.url); toast.success("Link skopiowany"); }} className="flex-1 inline-flex items-center justify-center gap-1 py-2 text-sm rounded-lg border border-slate-300 text-slate-700">
                    <Copy size={14} /> Kopiuj link
                  </button>
                  <a href={session.url} target="_blank" rel="noreferrer" className="flex-1 inline-flex items-center justify-center gap-1 py-2 text-sm rounded-lg border border-slate-300 text-slate-700">
                    <ExternalLink size={14} /> Otwórz na tym urządzeniu
                  </a>
                </div>
              </>
            ) : (
              <div className="text-center space-y-3">
                <p className="text-sm text-slate-700">
                  {state.status === "locked" ? "Kod został zablokowany po zbyt wielu błędnych próbach PIN." : state.status === "ended" ? "Sesja została zakończona." : "Kod QR wygasł."}
                </p>
                <button type="button" onClick={() => { setSession(null); setError(""); }} className="px-4 py-2 rounded-lg bg-teal-600 text-white font-semibold">Wygeneruj nowy kod</button>
              </div>
            )}

            {state.uploads.length > 0 && (
              <div className="border-t pt-3">
                <p className="text-xs font-semibold text-slate-500 mb-1">PRZESŁANE Z TELEFONU</p>
                <ul className="text-sm text-slate-700 space-y-1">
                  {state.uploads.map((upload, index) => (
                    <li key={index} className="flex justify-between gap-2">
                      <span className="truncate">{upload.name}{upload.combined ? ` (${upload.files} str. w 1 PDF)` : ""}</span>
                      <span className="text-xs text-slate-400">{new Date(upload.at).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" })}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button type="button" onClick={finish} className="w-full py-2 text-sm rounded-lg bg-slate-100 text-slate-800 font-medium">
              {state.uploads.length ? "Gotowe" : "Zakończ"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
