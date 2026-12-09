import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useUser } from "../../context/userContext";
import {
  User,
  Users,
  ShieldCheck,
  Clock,
  Stethoscope,
  BarChart3,
  FileStack,
  MessageSquare,
  Trash2,
  ArrowRight,
  Server,
  Newspaper,
  Package,
  CalendarCheck,
  GraduationCap,
  LayoutGrid,
  Plug,
  ClipboardList,
  HeartPulse,
} from "lucide-react";
import SpecializationManagement from "./SpecializationManagement";

const settingsCards = [
  {
    id: "profile",
    title: "Mój profil",
    description:
      "Zarządzanie danymi osobowymi użytkownika, aktualizacja numeru telefonu oraz zmiana hasła dostępu",
    icon: User,
    to: "/administracja/profil",
    roles: ["admin", "doctor", "receptionist"],
  },
  {
    id: "ehealth",
    title: "Integracje e-Zdrowie",
    description:
      "Poświadczenia P1/Medfile, test połączenia oraz limity unikalnych lekarzy na usługę w miesiącu",
    icon: Plug,
    to: "/administracja/integracje-ezdrowie",
    roles: ["admin"],
  },
  {
    id: "website-booking",
    title: "Rezerwacje ze strony",
    description: "Które kalendarze lekarzy strona internetowa może rezerwować (przełącznik „online booking”)",
    icon: Plug,
    to: "/administracja/rezerwacje-strona",
    roles: ["admin"],
  },
  {
    id: "user-settings",
    title: "Ustawienia użytkowników",
    description:
      "Zarządzanie kontami użytkowników, role, uprawnienia oraz lista personelu i pacjentów",
    icon: Users,
    to: "/administracja/konta",
    roles: ["admin"],
  },
  {
    id: "2fa",
    title: "Uwierzytelnianie 2FA",
    description:
      "Konfiguracja wieloskładnikowej weryfikacji tożsamości w celu zwiększenia bezpieczeństwa logowania",
    icon: ShieldCheck,
    to: "/administracja/bezpieczenstwo/2fa",
    roles: ["admin", "doctor", "receptionist"],
  },
  {
    id: "schedule",
    title: "Harmonogram",
    description:
      "Definiowanie godzin dostępności, planowanie przerw oraz zarządzanie kalendarzem pracy lekarza",
    icon: Clock,
    to: "/lekarz/harmonogram",
    roles: ["doctor"],
  },
  {
    id: "visit-templates",
    title: "Szablony wizyty",
    description:
      "Tworzenie i edycja predefiniowanych opisów medycznych wykorzystywanych w trakcie karty badania",
    icon: Stethoscope,
    to: "/administracja/szablony-dokumentow",
    roles: ["admin", "doctor"],
  },
  {
    id: "visit-config",
    title: "Konfiguracja wizyty",
    description:
      "Ustawienia wizyt, terminów i konfiguracja rezerwacji (tylko administrator)",
    icon: CalendarCheck,
    to: "/administracja/konfiguracja-wizyt",
    roles: ["admin"],
  },
  {
    id: "reports",
    title: "Raporty",
    description:
      "Generowanie szczegółowych zestawień statystycznych oraz raportów z przeprowadzonych wizyt",
    icon: BarChart3,
    to: "/administracja/dane",
    roles: ["admin", "doctor", "receptionist"],
  },
  {
    id: "document-templates",
    title: "Szablony dokumentów",
    description:
      "Wzory dokumentów spoza P1. Administrator tworzy szablon i przypisuje go lekarzom.",
    icon: FileStack,
    to: "/administracja/repo-dokumentow",
    roles: ["admin"],
  },
  {
    id: "internal-orders",
    title: "Zlecenia wewnętrzne",
    description:
      "Historia badań i konsultacji specjalistycznych zleconych w przychodni, z filtrami dla recepcji i administratora.",
    icon: ClipboardList,
    to: "/administracja/zlecenia-wewnetrzne",
    roles: ["admin", "doctor", "receptionist"],
  },
  {
    id: "my-document-templates",
    title: "Moje wzory dokumentów",
    description:
      "Własne wzory zaświadczeń i informacji. Widoczne tylko dla Ciebie przy wystawianiu dokumentu z wizyty.",
    icon: FileStack,
    to: "/moje-wzory-dokumentow",
    roles: ["doctor"],
  },
  {
    id: "my-ehealth",
    title: "Moje ustawienia e-Zdrowie",
    description:
      "Twoje konto eWUŚ (login, hasło, klucz MFA), certyfikat ZUS, recepty dla siebie i rodziny oraz komórka domyślna.",
    icon: HeartPulse,
    to: "/moje-ustawienia-e-zdrowie",
    roles: ["doctor"],
  },
  {
    id: "sms",
    title: "Ustawienia SMS",
    description:
      "Szablony wiadomości SMS, wysyłanie powiadomień oraz konfiguracja komunikacji z pacjentami",
    icon: MessageSquare,
    to: "/administracja/sms",
    roles: ["admin", "receptionist"],
  },
  {
    id: "permanent-delete",
    title: "Trwale usuwanie",
    description:
      "Trwałe usuwanie rekordów z bazy danych, statystyki usunięć oraz zarządzanie danymi usuniętymi z systemu",
    icon: Trash2,
    to: "/administracja/trwale-usuwanie",
    roles: ["admin"],
  },
  {
    id: "ip-config",
    title: "Konfiguracja IP",
    description:
      "Ustawienia adresów IP i dostępu sieciowego do systemu (tylko administrator)",
    icon: Server,
    to: "/administracja/konfiguracja-ip",
    roles: ["admin"],
  },
  {
    id: "news",
    title: "Aktualności",
    description:
      "Zarządzanie aktualnościami i komunikatami wyświetlanymi na stronie",
    icon: Newspaper,
    to: "/administracja/aktualnosci",
    roles: ["admin"],
  },
  {
    id: "services",
    title: "Usługi",
    description:
      "Zarządzanie usługami medycznymi oferowanymi w placówce",
    icon: Package,
    to: "/administracja/uslugi",
    roles: ["admin"],
  },
];

const SettingsCard = ({ card }) => {
  const navigate = useNavigate();
  const Icon = card.icon;

  const handleClick = () => {
    navigate(card.to);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={handleClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleClick();
        }
      }}
      className="bg-white rounded-lg border border-gray-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.06)] p-5 hover:shadow-[0_2px_8px_rgba(0,0,0,0.08)] transition-shadow cursor-pointer text-left focus:outline-none focus:ring-2 focus:ring-teal-500 focus:ring-offset-2"
    >
      <div className="flex items-start gap-3">
        <span
          className="flex-shrink-0 flex items-center justify-center w-11 h-11 rounded-lg bg-gray-100 text-teal-600"
          aria-hidden
        >
          <Icon size={22} strokeWidth={2} />
        </span>
        <div className="flex-1 min-w-0">
          <h3 className="font-bold text-gray-800 mb-2">{card.title}</h3>
          <p className="text-sm text-gray-500 leading-snug mb-4">{card.description}</p>
          <span className="inline-flex items-center gap-1 text-sm font-medium text-teal-600 hover:underline">
            Zarządzaj
            <ArrowRight size={16} className="flex-shrink-0" />
          </span>
        </div>
      </div>
    </div>
  );
};

const SystemSettingsPage = () => {
  const { user } = useUser();
  const role = user?.role || "admin";
  const [activeTab, setActiveTab] = useState("overview");

  const visibleCards = settingsCards.filter(
    (card) => card.roles.includes(role)
  );

  const showSpecializationsTab = role === "admin";

  return (
    <div className="min-h-screen bg-gray-100">
      <div className="w-full max-w-6xl mx-auto px-4 py-8">
        <header className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900 mb-1">
            Ustawienia systemowe
          </h1>
          <p className="text-sm text-gray-500">
            Konfiguruj system według swoich potrzeb i preferencji
          </p>
        </header>

        {showSpecializationsTab && (
          <div
            className="flex flex-wrap gap-2 border-b border-gray-200 mb-8"
            role="tablist"
            aria-label="Sekcje ustawień"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "overview"}
              onClick={() => setActiveTab("overview")}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-t-lg border-b-2 -mb-px transition-colors ${
                activeTab === "overview"
                  ? "border-teal-600 text-teal-700 bg-white"
                  : "border-transparent text-gray-600 hover:text-gray-900 hover:bg-gray-50"
              }`}
            >
              <LayoutGrid size={18} aria-hidden />
              Przegląd
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "specializations"}
              onClick={() => setActiveTab("specializations")}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-t-lg border-b-2 -mb-px transition-colors ${
                activeTab === "specializations"
                  ? "border-teal-600 text-teal-700 bg-white"
                  : "border-transparent text-gray-600 hover:text-gray-900 hover:bg-gray-50"
              }`}
            >
              <GraduationCap size={18} aria-hidden />
              Specjalizacje lekarskie
            </button>
          </div>
        )}

        {activeTab === "overview" && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {visibleCards.map((card) => (
              <SettingsCard key={card.id} card={card} />
            ))}
          </div>
        )}

        {showSpecializationsTab && activeTab === "specializations" && (
          <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-6 md:p-8">
            <div className="mb-6">
              <h2 className="text-xl font-bold text-gray-900">
                Specjalizacje lekarskie
              </h2>
              <p className="text-sm text-gray-500 mt-1">
                Dodawaj i edytuj specjalizacje przypisywane do lekarzy przy tworzeniu konta oraz w
                rezerwacjach.
              </p>
            </div>
            <SpecializationManagement />
          </div>
        )}
      </div>
    </div>
  );
};

export default SystemSettingsPage;
