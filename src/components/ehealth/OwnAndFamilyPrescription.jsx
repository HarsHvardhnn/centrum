import React, { useState } from "react";
import { FileText } from "lucide-react";
import { useUser } from "../../context/userContext";
import EPrescriptionIssueModal from "./EPrescriptionIssueModal";

/**
 * Menu shortcut for a prescription "pro auctore" (for the doctor) or "pro familiae" (for a family member).
 * It opens the normal prescription window without a visit and without a patient, so nothing is taken from another patient.
 */
export default function OwnAndFamilyPrescription() {
  const { user } = useUser();
  const [kind, setKind] = useState("");
  const doctorName = typeof user?.name === "string" ? user.name : `${user?.name?.first || ""} ${user?.name?.last || ""}`.trim();

  const choices = [
    { value: "PA", title: "Dla siebie (pro auctore)", text: "Recepta dla lekarza. Dane (nazwisko, PESEL, adres) są brane z Twojego konta." },
    { value: "PF", title: "Dla członka rodziny (pro familiae)", text: "Recepta dla członka rodziny. Dane osoby wpisujesz w dokumencie." },
  ];

  return (
    <div className="p-6 max-w-3xl">
      <h1 className="text-xl font-bold text-slate-900">Recepta dla siebie i rodziny</h1>
      <p className="mt-1 text-sm text-slate-600">Wystawiasz receptę bez wizyty pacjenta. Dokument nie jest powiązany z żadną wizytą.</p>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {choices.map((choice) => (
          <button
            key={choice.value}
            type="button"
            onClick={() => setKind(choice.value)}
            className="text-left rounded-xl border border-slate-200 bg-white p-4 hover:border-teal-600 hover:shadow-sm"
          >
            <FileText className="h-5 w-5 text-teal-600" />
            <div className="mt-2 text-sm font-bold text-slate-900">{choice.title}</div>
            <div className="mt-1 text-xs text-slate-600">{choice.text}</div>
          </button>
        ))}
      </div>
      {kind && (
        <EPrescriptionIssueModal
          key={kind}
          open
          onClose={() => setKind("")}
          visitId={null}
          patientId={null}
          patient={{ doctorName }}
          initialPayload={{ kind }}
          diagnoses={[]}
        />
      )}
    </div>
  );
}
