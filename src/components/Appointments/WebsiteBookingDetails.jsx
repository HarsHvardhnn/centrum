import React from "react";

const NOTIFY = { sent: "wysłany", queued: "w kolejce", failed: "nie wysłano", skipped: "nie wysyłano" };

function Row({ label, children }) {
  return (
    <div>
      <dt className="text-gray-500 inline">{label}: </dt>
      <dd className="inline text-gray-900">{children || "—"}</dd>
    </div>
  );
}

/**
 * "Rezerwacja ze strony – szczegóły": the booking as the website sent it. Consents are the saved record of what the
 * person agreed to (text, version, who, when) and cannot be changed here.
 */
export default function WebsiteBookingDetails({ website }) {
  if (!website) return null;
  const n = website.notifications || {};
  return (
    <div className="mb-4 space-y-3">
      <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-100">
        <h4 className="text-sm font-medium text-gray-800 mb-2">Rezerwacja</h4>
        <dl className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-sm">
          <Row label="Numer rezerwacji">{`${website.siteBookingId} · ${website.bookingId}`}</Row>
          <Row label="Utworzono">{website.createdAt}</Row>
          <Row label="Lekarz / pracownia">{website.doctor}</Row>
          <Row label="Usługa">{website.service}</Row>
          <Row label="Cena">{website.price}</Row>
          <Row label="Długość">{website.durationMin ? `${website.durationMin} min` : null}</Row>
          <Row label="Tryb">{website.mode}</Row>
          <Row label="Płatność">{website.payment}</Row>
          <Row label="Dla kogo">{website.forWhom}</Row>
          <Row label="Telefon kontaktowy">{website.phone}</Row>
          <Row label="E-mail kontaktowy">{website.email || "brak"}</Row>
          <Row label="Potwierdzenie">{`SMS: ${NOTIFY[n.sms] || n.sms} · e-mail: ${NOTIFY[n.email] || n.email}${n.at ? ` · ${n.at}` : ""}`}</Row>
        </dl>
        <div className="mt-2 text-sm">
          <span className="text-gray-500">Wiadomość pacjenta: </span>
          <span className="text-gray-900 whitespace-pre-wrap">{website.note}</span>
        </div>
      </div>
      <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
        <h4 className="text-sm font-medium text-gray-800 mb-2">Zgody (zapis z chwili rezerwacji – bez możliwości zmiany)</h4>
        {website.consents?.length ? (
          <ul className="space-y-2">
            {website.consents.map((c) => (
              <li key={c.code} className="rounded-md border border-gray-200 bg-white p-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-gray-900">{c.code} v{String(c.version || "").replace(/^v/i, "")}</span>
                  {c.versionDate && <span className="text-xs text-gray-500">z dnia {c.versionDate.split("-").reverse().join(".")}</span>}
                  {c.name && <span className="text-xs text-gray-600">{c.name}</span>}
                  <span className={`ml-auto rounded px-2 py-0.5 text-xs font-bold ${c.accepted ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>{c.accepted ? "Tak" : "Nie"}</span>
                </div>
                {c.text && <p className="mt-1 whitespace-pre-wrap text-xs text-gray-700">{c.text}</p>}
                <p className="mt-1 text-xs text-gray-500">
                  Udzielił(a): {c.givenBy}{c.acceptedAt ? ` · ${c.acceptedAt}` : ""}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-500">Brak zgód w rezerwacji.</p>
        )}
      </div>
    </div>
  );
}
