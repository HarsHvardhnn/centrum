import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Camera, FileText, Images, Loader2, X, ArrowUp, ArrowDown, CheckCircle2, Lock } from "lucide-react";

/**
 * Page the doctor opens after scanning the QR code on the visit screen. No login: the link (one visit) and the PIN
 * from SMS / e-mail are the key. Photos are shrunk on the phone, then the server can merge them into one PDF.
 */

const API = String(import.meta.env.VITE_REACT_APP_API_BASE_URL || "https://backend.centrummedyczne7.pl").replace(/\/+$/, "");
const DOC_TYPES = [
  "Wynik badania laboratoryjnego",
  "Wynik histopatologiczny",
  "Opis badania obrazowego (USG / RTG / TK / MR)",
  "Zlecenie badania",
  "Dokument z konsultacji",
  "Dokument zabiegu / procedury",
  "Zalecenia medyczne",
  "Recepta / informacja o leczeniu",
  "Inny dokument medyczny",
];
const MAX_PDF_BYTES = 12 * 1024 * 1024;
const MAX_ITEMS = 20;

async function callApi(path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !(body instanceof FormData)) headers["Content-Type"] = "application/json";
  const response = await fetch(`${API}/api/visit-upload${path}`, {
    method,
    headers,
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => ({}));
  return { status: response.status, ok: response.ok, json };
}

/** Phone photos are 3-8 MB: redraw on a canvas at most 2200 px wide as JPEG (also turns HEIC into JPEG and fixes rotation). */
async function shrinkImage(file) {
  const max = 2200;
  let source;
  let width;
  let height;
  try {
    source = await createImageBitmap(file);
    width = source.width;
    height = source.height;
  } catch {
    source = await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(url);
        resolve(image);
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("decode"));
      };
      image.src = url;
    });
    width = source.naturalWidth;
    height = source.naturalHeight;
  }
  const scale = Math.min(1, max / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  source.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob) throw new Error("encode");
  return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "zdjecie"}.jpg`, { type: "image/jpeg" });
}

function Shell({ children }) {
  return (
    <div className="min-h-screen bg-slate-50 flex justify-center px-4 py-6">
      <div className="w-full max-w-md">
        <div className="text-center mb-5">
          <p className="text-xs font-semibold tracking-widest text-teal-700">CM7MED</p>
          <h1 className="text-lg font-bold text-slate-900">Dokumenty wizyty</h1>
        </div>
        {children}
      </div>
    </div>
  );
}

const card = "bg-white rounded-xl border border-slate-200 p-4 shadow-sm";
const input = "w-full px-3 py-2.5 bg-white border border-slate-300 rounded-lg text-base focus:outline-none focus:ring-2 focus:ring-teal-500";

export default function PhoneUploadPage() {
  const { token } = useParams();
  const [phase, setPhase] = useState("loading"); // loading | gone | pin | form | done
  const [uploadToken, setUploadToken] = useState("");
  const [visit, setVisit] = useState(null);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [busy, setBusy] = useState(false);

  const [items, setItems] = useState([]); // { id, file, preview, isPdf }
  const [reading, setReading] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState("Inny dokument medyczny");
  const [description, setDescription] = useState("");
  const [combine, setCombine] = useState(true);
  const [error, setError] = useState("");
  const [sentList, setSentList] = useState([]);
  const nextId = useRef(1);
  const cameraRef = useRef(null);
  const galleryRef = useRef(null);

  useEffect(() => {
    let alive = true;
    callApi(`/public/${encodeURIComponent(token)}`).then(({ ok }) => alive && setPhase(ok ? "pin" : "gone"), () => alive && setPhase("gone"));
    return () => {
      alive = false;
    };
  }, [token]);

  useEffect(() => () => items.forEach((item) => item.preview && URL.revokeObjectURL(item.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const submitPin = async (event) => {
    event.preventDefault();
    setBusy(true);
    setPinError("");
    try {
      const { ok, status, json } = await callApi(`/public/${encodeURIComponent(token)}/verify`, { method: "POST", body: { pin } });
      if (ok) {
        setUploadToken(json.data.uploadToken);
        setVisit(json.data.visit);
        setPhase("form");
      } else if (status === 410 || status === 423) {
        setPhase("gone");
      } else {
        setPinError(json.message || "Nie udało się sprawdzić kodu.");
      }
    } catch {
      setPinError("Brak połączenia. Spróbuj ponownie.");
    } finally {
      setBusy(false);
    }
  };

  const addFiles = useCallback(async (list) => {
    const files = Array.from(list || []);
    if (!files.length) return;
    setError("");
    setReading(true);
    const added = [];
    for (const file of files) {
      try {
        if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
          if (file.size > MAX_PDF_BYTES) throw new Error("big");
          added.push({ id: nextId.current++, file, preview: "", isPdf: true });
        } else {
          const small = await shrinkImage(file);
          added.push({ id: nextId.current++, file: small, preview: URL.createObjectURL(small), isPdf: false });
        }
      } catch (err) {
        setError(err.message === "big" ? `Plik „${file.name}” jest większy niż 12 MB.` : `Nie można odczytać pliku „${file.name}”. Spróbuj zrobić zdjęcie jeszcze raz.`);
      }
    }
    setItems((current) => [...current, ...added].slice(0, MAX_ITEMS));
    setReading(false);
  }, []);

  const removeItem = (id) =>
    setItems((current) => {
      const gone = current.find((item) => item.id === id);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return current.filter((item) => item.id !== id);
    });
  const moveItem = (index, delta) =>
    setItems((current) => {
      const target = index + delta;
      if (target < 0 || target >= current.length) return current;
      const copy = [...current];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });

  const send = async () => {
    if (!items.length) return setError("Dodaj zdjęcia lub plik PDF.");
    setBusy(true);
    setError("");
    const form = new FormData();
    items.forEach((item) => form.append("files", item.file, item.file.name));
    form.append("name", name.trim());
    form.append("type", type);
    form.append("description", description.trim());
    form.append("combine", String(combine && items.length > 1));
    try {
      const { ok, status, json } = await callApi(`/public/${encodeURIComponent(token)}/documents`, { method: "POST", token: uploadToken, body: form });
      if (ok) {
        setSentList(json.data.documents || []);
        items.forEach((item) => item.preview && URL.revokeObjectURL(item.preview));
        setItems([]);
        setName("");
        setDescription("");
        setPhase("done");
      } else if (status === 410) {
        setPhase("gone");
      } else if (status === 401) {
        setPin("");
        setPhase("pin");
        setPinError("Sesja wygasła. Wpisz kod PIN jeszcze raz.");
      } else {
        setError(json.message || "Nie udało się wysłać dokumentu.");
      }
    } catch {
      setError("Brak połączenia. Twoje zdjęcia nadal tu są — spróbuj ponownie.");
    } finally {
      setBusy(false);
    }
  };

  if (phase === "loading") {
    return (
      <Shell>
        <div className={`${card} flex justify-center py-10`}>
          <Loader2 className="animate-spin text-teal-600" />
        </div>
      </Shell>
    );
  }

  if (phase === "gone") {
    return (
      <Shell>
        <div className={`${card} text-center space-y-2`}>
          <Lock className="mx-auto text-slate-400" />
          <p className="font-semibold text-slate-900">Ten link już nie działa</p>
          <p className="text-sm text-slate-600">Kod QR wygasł, został zablokowany albo zastąpiony nowym. Wygeneruj nowy kod QR na ekranie wizyty.</p>
        </div>
      </Shell>
    );
  }

  if (phase === "pin") {
    return (
      <Shell>
        <form onSubmit={submitPin} className={`${card} space-y-4`}>
          <p className="text-sm text-slate-700">Wpisz 6-cyfrowy kod PIN, który dostałeś SMS-em lub e-mailem.</p>
          <input
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            placeholder="••••••"
            className={`${input} text-center text-2xl tracking-[0.5em]`}
          />
          {pinError && <p className="text-sm text-red-600">{pinError}</p>}
          <button type="submit" disabled={busy || pin.length !== 6} className="w-full py-3 rounded-lg bg-teal-600 text-white font-semibold disabled:opacity-50">
            {busy ? "Sprawdzanie..." : "Dalej"}
          </button>
        </form>
      </Shell>
    );
  }

  if (phase === "done") {
    return (
      <Shell>
        <div className={`${card} space-y-3 text-center`}>
          <CheckCircle2 className="mx-auto text-teal-600" size={36} />
          <p className="font-semibold text-slate-900">Dokument wysłany do wizyty</p>
          <ul className="text-sm text-slate-600 space-y-1">
            {sentList.map((doc, index) => (
              <li key={index}>{doc.name}</li>
            ))}
          </ul>
          <button onClick={() => setPhase("form")} className="w-full py-3 rounded-lg bg-teal-600 text-white font-semibold">
            Dodaj kolejny dokument
          </button>
          <p className="text-xs text-slate-500">Dokument jest już widoczny na ekranie wizyty. Możesz zamknąć tę stronę.</p>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="space-y-4">
        {visit && (
          <p className="text-sm text-slate-600 text-center">
            Wizyta{visit.patient ? `: ${visit.patient}` : ""}
            {visit.date ? `, ${new Date(visit.date).toLocaleDateString("pl-PL")}` : ""}
            {visit.time ? ` ${visit.time}` : ""}
          </p>
        )}

        <div className={`${card} space-y-3`}>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => cameraRef.current?.click()} className="flex flex-col items-center gap-1 py-4 rounded-lg border-2 border-dashed border-teal-300 text-teal-700 font-medium">
              <Camera /> Zrób zdjęcie
            </button>
            <button type="button" onClick={() => galleryRef.current?.click()} className="flex flex-col items-center gap-1 py-4 rounded-lg border-2 border-dashed border-slate-300 text-slate-700 font-medium">
              <Images /> Z galerii / plik
            </button>
          </div>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} />
          <input ref={galleryRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} />
          <p className="text-xs text-slate-500">JPG, PNG, zdjęcia z telefonu i PDF. Możesz dodać kilka stron, jedna po drugiej.</p>
          {reading && <p className="text-sm text-slate-600 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Przygotowuję zdjęcia...</p>}

          {items.length > 0 && (
            <ul className="space-y-2">
              {items.map((item, index) => (
                <li key={item.id} className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 border border-slate-200">
                  {item.isPdf ? (
                    <div className="w-12 h-12 rounded bg-white border flex items-center justify-center"><FileText size={20} className="text-slate-500" /></div>
                  ) : (
                    <img src={item.preview} alt="" className="w-12 h-12 object-cover rounded" />
                  )}
                  <span className="flex-1 text-sm text-slate-700 truncate">Strona {index + 1}: {item.file.name}</span>
                  <button type="button" onClick={() => moveItem(index, -1)} disabled={index === 0} className="p-1.5 text-slate-500 disabled:opacity-30" aria-label="W górę"><ArrowUp size={16} /></button>
                  <button type="button" onClick={() => moveItem(index, 1)} disabled={index === items.length - 1} className="p-1.5 text-slate-500 disabled:opacity-30" aria-label="W dół"><ArrowDown size={16} /></button>
                  <button type="button" onClick={() => removeItem(item.id)} className="p-1.5 text-red-500" aria-label="Usuń"><X size={16} /></button>
                </li>
              ))}
            </ul>
          )}

          {items.length > 1 && (
            <label className="flex items-start gap-2 text-sm text-slate-800">
              <input type="checkbox" checked={combine} onChange={(event) => setCombine(event.target.checked)} className="mt-1 h-4 w-4 rounded text-teal-600" />
              <span>
                <span className="font-medium">Połącz w jeden dokument PDF</span>
                <span className="block text-xs text-slate-500">{combine ? `Liczba stron: ${items.length} → 1 dokument` : `${items.length} osobne dokumenty`}</span>
              </span>
            </label>
          )}
        </div>

        <div className={`${card} space-y-3`}>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Nazwa dokumentu</label>
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={150} placeholder="np. Morfologia krwi" className={input} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Typ dokumentu</label>
            <select value={type} onChange={(event) => setType(event.target.value)} className={input}>
              {DOC_TYPES.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Opis</label>
            <textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={1000} rows={3} placeholder="Krótki komentarz do dokumentu..." className={input} />
          </div>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="button" onClick={send} disabled={busy || reading || !items.length} className="w-full py-3.5 rounded-lg bg-teal-600 text-white font-semibold text-base disabled:opacity-50">
          {busy ? "Wysyłanie..." : items.length > 1 && combine ? "Wyślij jako jeden PDF" : "Wyślij do wizyty"}
        </button>
      </div>
    </Shell>
  );
}
