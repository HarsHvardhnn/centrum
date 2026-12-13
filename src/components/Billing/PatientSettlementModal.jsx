import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Loader,
  Plus,
  Trash2,
  X,
  Eye,
  Printer,
  FileDown,
  Pencil,
  Mail,
  Download,
} from "lucide-react";
import { toast } from "sonner";
import billingHelper, {
  invoiceGeneratedFromReceiptNote,
  INVOICE_SAVED_EVENT,
} from "../../helpers/billingHelper";
import { queryKeys } from "../../lib/queryKeys";
import { useUser } from "../../context/userContext";
import { formatPersonName } from "../../utils/formatPersonName";
import { translateStatus } from "../../utils/statusHelper";
import ServiceSelectionModal from "../Doctor/SingleDoctor/patient-details/ServiceSelectionModal";
import {
  DEFAULT_VAT_EXEMPTION_TEXT,
  isZwTax,
  lineItemToInvoicePosition,
  normalizeTaxRate,
  taxSelectValue,
  VAT_RATE_PRESETS,
} from "../../utils/invoiceVat";
import {
  DEFAULT_LINE_ITEM_UNIT,
  LINE_ITEM_UNITS,
  normalizeLineItemUnit,
} from "../../utils/lineItemUnits";

const PAYMENT_METHODS = [
  { value: "cash", label: "Gotówka" },
  { value: "card", label: "Karta" },
  { value: "blik", label: "BLIK" },
  { value: "bank_transfer", label: "Przelew" },
  { value: "online", label: "Online" },
  { value: "package", label: "Pakiet / abonament" },
  { value: "other", label: "Inne" },
];

const SELLER_READONLY = {
  name: "CM7 SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ",
  street: "ul. Powstańców Warszawy 7/1.5",
  postCode: "26-110",
  city: "Skarżysko-Kamienna",
  taxNo: "6631891951",
  regon: "541934650",
  krs: "0001177361",
  email: "biuro@centrummedyczne7.pl",
};

function toMoney(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}

function isFormalInvoiceNumber(value) {
  return /^\d+\/\d{2}\/\d{4}$/.test(String(value || "").trim());
}

function formatFvInvoiceNumber(number) {
  const n = String(number || "").trim();
  if (!n) return "";
  if (/^FV\//i.test(n)) return n;
  if (/^P\//i.test(n)) return `FV/${n.slice(2)}`;
  return `FV/${n}`;
}

function headerDocumentLabel(bill, issuedNumber) {
  const invoiceNumber = String(
    issuedNumber || bill?.invoiceSnapshot?.number || bill?.invoiceId || ""
  ).trim();
  if (
    bill?.documentType === "invoice" ||
    isFormalInvoiceNumber(invoiceNumber)
  ) {
    return invoiceNumber ? `Faktura ${invoiceNumber}` : "";
  }
  if (bill?.documentType === "fiscal_receipt" && bill?.internalTxnId) {
    return bill.internalTxnId;
  }
  return "";
}

function toDateInput(value) {
  const d = value ? new Date(value) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** YYYY-MM-DD without timezone shift (appointment dates are calendar days). */
function ymdFromValue(value) {
  if (!value) return "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(0, 10);
  }
  return toDateInput(value);
}

function appointmentYmd(bill) {
  return ymdFromValue(bill?.appointment?.date || bill?.saleDate);
}

function hasLinkedReceipt(bill) {
  if (!bill) return false;
  return Boolean(
    String(bill.internalTxnId || "").trim() ||
      String(bill.receiptNumber || "").trim()
  );
}

function isIssuedInvoice(bill) {
  const snap = bill?.invoiceSnapshot;
  return Boolean(snap?.number) && snap?.status && snap.status !== "draft";
}

function isSettledReceiptView(bill) {
  return hasLinkedReceipt(bill) && !isIssuedInvoice(bill);
}

function patientName(patient) {
  if (!patient) return "Pacjent";
  if (typeof patient.name === "string") return patient.name;
  return `${patient.name?.first || ""} ${patient.name?.last || ""}`.trim() || "Pacjent";
}

function doctorName(appointment) {
  const d = appointment?.doctor;
  if (!d) return "—";
  if (typeof d.name === "string") return d.name;
  return `${d.name?.first || ""} ${d.name?.last || ""}`.trim() || "—";
}

function buildLineItemsFromBill(bill) {
  if (Array.isArray(bill?.lineItems) && bill.lineItems.length) {
    return bill.lineItems.map((i) => ({
      key: i._id || `${i.kind}-${i.name}-${Math.random()}`,
      serviceId: i.serviceId?._id || i.serviceId || null,
      name: i.name,
      kind: i.kind || "service",
      basePrice: toMoney(i.basePrice),
      discount: toMoney(i.discount),
      discountReason: i.discountReason || "",
      finalPrice: toMoney(
        i.finalPrice != null ? i.finalPrice : Math.max(0, toMoney(i.basePrice) - toMoney(i.discount))
      ),
      quantity: i.quantity || 1,
      unit: normalizeLineItemUnit(i.unit || DEFAULT_LINE_ITEM_UNIT),
      status: i.status || "active",
      tax: normalizeTaxRate(i.tax),
    }));
  }
  const items = (bill?.services || []).map((s) => {
    const base = toMoney(s.price);
    return {
      key: s.serviceId?._id || s.serviceId || `svc-${s.title}`,
      serviceId: s.serviceId?._id || s.serviceId || null,
      name: s.title,
      kind: "service",
      basePrice: base,
      discount: 0,
      discountReason: "",
      finalPrice: base,
      quantity: 1,
      unit: DEFAULT_LINE_ITEM_UNIT,
      status: s.status || "active",
      tax: "zw",
    };
  });
  if (toMoney(bill?.consultationCharges) > 0) {
    items.push({
      key: "consultation",
      serviceId: null,
      name: "Konsultacja",
      kind: "consultation",
      basePrice: toMoney(bill.consultationCharges),
      discount: 0,
      discountReason: "",
      finalPrice: toMoney(bill.consultationCharges),
      quantity: 1,
      unit: DEFAULT_LINE_ITEM_UNIT,
      status: "active",
      tax: "zw",
    });
  }
  if (toMoney(bill?.additionalCharges) > 0) {
    items.push({
      key: "additional-legacy",
      serviceId: null,
      name: bill.additionalChargeNote || "Opłata dodatkowa",
      kind: "additional",
      basePrice: toMoney(bill.additionalCharges),
      discount: 0,
      discountReason: "",
      finalPrice: toMoney(bill.additionalCharges),
      quantity: 1,
      unit: DEFAULT_LINE_ITEM_UNIT,
      status: "active",
      tax: "zw",
    });
  }
  const disc = toMoney(bill?.discount);
  if (disc > 0 && items.length) {
    const target = items.find((i) => i.kind === "service") || items[0];
    target.discount = disc;
    target.discountReason = target.discountReason || "Rabat";
    target.finalPrice = toMoney(Math.max(0, target.basePrice - disc));
  }
  return items;
}

const LoaderOverlay = () => (
  <div className="absolute inset-0 bg-white/70 z-10 flex items-center justify-center rounded-xl">
    <div className="flex items-center gap-2 text-gray-700">
      <Loader className="animate-spin" size={22} />
      <span>Ładowanie...</span>
    </div>
  </div>
);

/**
 * Patient Settlement modal — paragon default + optional Faktura form.
 */
const PatientSettlementModal = ({ isOpen, onClose, billId, onUpdate }) => {
  const queryClient = useQueryClient();
  const { user } = useUser() || {};
  const defaultIssuerName = formatPersonName(user, "");
  const [saving, setSaving] = useState(false);
  const [lineItems, setLineItems] = useState([]);
  const [documentType, setDocumentType] = useState("fiscal_receipt");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [amountReceived, setAmountReceived] = useState("");
  const [notes, setNotes] = useState("");
  const [hydratedBillId, setHydratedBillId] = useState(null);

  const {
    data: billRes,
    isLoading,
    isFetching,
  } = useQuery({
    queryKey: queryKeys.billDetail(billId, "settlement"),
    queryFn: () => billingHelper.getBillDetails(billId, { scope: "settlement" }),
    enabled: Boolean(isOpen && billId),
    staleTime: 60_000,
    gcTime: 5 * 60_000,
  });

  const bill = billRes?.success ? billRes.data : null;

  const displayPhone = (value) => {
    const phone = String(value || "").trim();
    if (!phone || /_no_phone_/i.test(phone)) return "";
    return phone;
  };

  // Invoice draft (independent snapshot fields)
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceNumberEditing, setInvoiceNumberEditing] = useState(false);
  const [place, setPlace] = useState("Skarżysko-Kamienna");
  const [issueDate, setIssueDate] = useState(toDateInput(new Date()));
  const [sellDate, setSellDate] = useState(toDateInput(new Date()));
  const [paymentDueKind, setPaymentDueKind] = useState("immediate");
  const [paymentDueDate, setPaymentDueDate] = useState(toDateInput(new Date()));
  const [buyer, setBuyer] = useState({
    name: "",
    street: "",
    postCode: "",
    city: "",
    taxNo: "",
    email: "",
    phone: "",
  });
  const [recipientName, setRecipientName] = useState("");
  const [issuerName, setIssuerName] = useState("");
  const [vatExemptionText, setVatExemptionText] = useState(
    DEFAULT_VAT_EXEMPTION_TEXT
  );
  const [issuedPdfUrl, setIssuedPdfUrl] = useState(null);
  const [issuedNumber, setIssuedNumber] = useState("");
  const [locked, setLocked] = useState(false);
  const [fromReceiptInvoice, setFromReceiptInvoice] = useState(false);
  const [receiptEditing, setReceiptEditing] = useState(false);
  const [pdfGenerating, setPdfGenerating] = useState(false);
  const [showServicePicker, setShowServicePicker] = useState(false);
  const suggestedInvoiceNumberRef = useRef("");

  const invoiceFromReceiptNote = invoiceGeneratedFromReceiptNote({
    ...(bill || {}),
    invoiceId: issuedNumber || bill?.invoiceId,
    documentType:
      fromReceiptInvoice || bill?.documentType === "invoice"
        ? "invoice"
        : bill?.documentType,
  });
  const showInvoiceOnTrxLine =
    fromReceiptInvoice ||
    documentType === "invoice" ||
    isIssuedInvoice(bill);
  const trxSecondaryNumber = showInvoiceOnTrxLine
    ? formatFvInvoiceNumber(
        issuedNumber || bill?.invoiceSnapshot?.number || bill?.invoiceId
      )
    : String(bill?.receiptNumber || "").trim();

  // Hydrate form once per bill open (avoid resetting while user edits)
  useEffect(() => {
    if (!isOpen || !bill || bill._id === hydratedBillId) return;

    setHydratedBillId(bill._id);
    setLineItems(buildLineItemsFromBill(bill));
    setDocumentType(bill.documentType === "invoice" ? "invoice" : "fiscal_receipt");
    setPaymentMethod(bill.paymentMethod || "cash");
    const receivedCash = Number(bill.amountReceived);
    const showReceived =
      bill.paymentMethod === "cash" &&
      (bill.paymentStatus === "paid") &&
      !(receivedCash > 0)
        ? String(toMoney(bill.totalAmount))
        : bill.amountReceived != null && bill.amountReceived !== ""
          ? String(bill.amountReceived)
          : "";
    setAmountReceived(showReceived);
    setNotes(bill.notes || "");

    const snap = bill.invoiceSnapshot;
    const prefill = bill.buyerPrefill || {};
    setBuyer({
      name: snap?.buyer?.name || prefill.name || patientName(bill.patient),
      street: snap?.buyer?.street || prefill.street || "",
      postCode: snap?.buyer?.postCode || prefill.postCode || "",
      city: snap?.buyer?.city || prefill.city || "",
      taxNo: snap?.buyer?.taxNo || "",
      email: snap?.buyer?.email || prefill.email || bill.patient?.email || "",
      phone: displayPhone(
        snap?.buyer?.phone || prefill.phone || bill.patient?.phoneNumber || bill.patient?.phone
      ),
    });
    setRecipientName(snap?.recipientName || "");
    const alreadyIssued =
      Boolean(snap?.number) && snap?.status && snap.status !== "draft";
    setIssuerName(alreadyIssued ? snap?.issuerName || "" : "");
    setPlace(snap?.place || "Skarżysko-Kamienna");
    const aptYmd = appointmentYmd(bill);
    const alreadySettled = Boolean(bill.settledAt) || alreadyIssued;
    const defaultIssue =
      ymdFromValue(
        alreadySettled
          ? snap?.issueDate || bill.billedAt || bill.settledAt
          : null
      ) || aptYmd || toDateInput(new Date());
    setIssueDate(defaultIssue);
    setSellDate(
      ymdFromValue(snap?.sellDate || bill.saleDate) || aptYmd || toDateInput(new Date())
    );
    setPaymentDueKind(snap?.paymentDueKind || "immediate");
    setPaymentDueDate(toDateInput(snap?.paymentDueDate || new Date()));
    const rawNumber = snap?.number || bill.invoiceId || "";
    const validNumber = /^\d+\/\d{2}\/\d{4}$/.test(String(rawNumber).trim());
    if (validNumber) {
      setInvoiceNumber(rawNumber);
      suggestedInvoiceNumberRef.current = rawNumber;
    } else {
      setInvoiceNumber("");
      suggestedInvoiceNumberRef.current = "";
    }
    if (snap?.vatExemptionText) setVatExemptionText(snap.vatExemptionText);

    setLocked(alreadyIssued || isSettledReceiptView(bill));
    setReceiptEditing(false);
    setFromReceiptInvoice(false);
    setInvoiceNumberEditing(false);
    setIssuedPdfUrl(bill.invoiceUrl || snap?.pdfUrl || null);
    setIssuedNumber(snap?.number || bill.invoiceId || "");
  }, [isOpen, bill, hydratedBillId]);

  // after "Edytuj" the form is filled again from the saved invoice
  useEffect(() => {
    const reload = (event) => { if (event.detail?.billId === billId) setHydratedBillId(null); };
    window.addEventListener(INVOICE_SAVED_EVENT, reload);
    return () => window.removeEventListener(INVOICE_SAVED_EVENT, reload);
  }, [billId]);

  useEffect(() => {
    if (!isOpen) {
      setHydratedBillId(null);
      suggestedInvoiceNumberRef.current = "";
      setShowServicePicker(false);
      setDocumentType("fiscal_receipt");
      setInvoiceNumber("");
      setInvoiceNumberEditing(false);
      setFromReceiptInvoice(false);
      setReceiptEditing(false);
      setLocked(false);
    }
  }, [isOpen]);

  // Preview next invoice number (does not consume the counter — issue allocates atomically)
  useEffect(() => {
    if (!isOpen || documentType !== "invoice" || locked || !issueDate) return;
    if (invoiceNumberEditing) return;
    const [year, month] = issueDate.split("-").map(Number);
    if (!year || !month) return;

    let cancelled = false;
    (async () => {
      try {
        const suggested = await billingHelper.suggestInvoiceId(month, year);
        if (cancelled || !suggested) return;
        setInvoiceNumber((current) => {
          if (!current || current === suggestedInvoiceNumberRef.current) {
            suggestedInvoiceNumberRef.current = suggested;
            return suggested;
          }
          return current;
        });
      } catch (_) {}
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, documentType, locked, issueDate, hydratedBillId, invoiceNumberEditing]);

  useEffect(() => {
    if (billRes && !billRes.success && isOpen && billId && !isLoading) {
      toast.error("Nie udało się pobrać rozliczenia");
    }
  }, [billRes, isOpen, billId, isLoading]);

  const total = useMemo(
    () => toMoney(lineItems.reduce((s, i) => s + toMoney(i.finalPrice), 0)),
    [lineItems]
  );

  const showVatExemptionField = useMemo(
    () => documentType === "invoice" && lineItems.some((i) => isZwTax(i.tax)),
    [documentType, lineItems]
  );

  const documentVatSelect = useMemo(() => {
    if (!lineItems.length) return "zw";
    const values = [...new Set(lineItems.map((i) => taxSelectValue(i.tax)))];
    return values.length === 1 ? values[0] : "mixed";
  }, [lineItems]);

  const documentCustomVat = useMemo(() => {
    if (documentVatSelect !== "custom" || !lineItems.length) return "";
    const rates = [...new Set(lineItems.map((i) => String(normalizeTaxRate(i.tax))))];
    return rates.length === 1 && rates[0] !== "zw" ? rates[0] : "";
  }, [documentVatSelect, lineItems]);

  const invoicePositions = useMemo(
    () => lineItems.map((line) => lineItemToInvoicePosition(line)),
    [lineItems]
  );

  const changeDue = useMemo(() => {
    if (paymentMethod !== "cash" || amountReceived === "") return null;
    return toMoney(Math.max(0, toMoney(amountReceived) - total));
  }, [paymentMethod, amountReceived, total]);

  const updateLine = (key, patch) => {
    setLineItems((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...patch };
        if (patch.basePrice != null || patch.discount != null) {
          const base = toMoney(next.basePrice);
          const disc = toMoney(next.discount);
          next.finalPrice = toMoney(Math.max(0, base - disc));
        }
        return next;
      })
    );
  };

  const addAdditionalCharge = () => {
    setLineItems((prev) => [
      ...prev,
      {
        key: `add-${Date.now()}`,
        serviceId: null,
        name: "",
        kind: "additional",
        basePrice: 0,
        discount: 0,
        discountReason: "",
        finalPrice: 0,
        quantity: 1,
        unit: DEFAULT_LINE_ITEM_UNIT,
        status: "active",
        tax: "zw",
      },
    ]);
  };

  const addServicesFromCatalog = async (payload) => {
    const picked = payload?.services || [];
    if (!picked.length) {
      setShowServicePicker(false);
      return;
    }
    setLineItems((prev) => {
      const next = [...prev];
      picked.forEach((svc) => {
        const qty = Number(svc.quantity) > 0 ? Number(svc.quantity) : 1;
        const unit = toMoney(svc.price);
        const lineTotal = toMoney(unit * qty);
        next.push({
          key: `svc-${svc.serviceId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          serviceId: svc.serviceId,
          name: svc.title || "Usługa",
          kind: "service",
          basePrice: lineTotal,
          discount: 0,
          discountReason: "",
          finalPrice: lineTotal,
          quantity: qty,
          unit: DEFAULT_LINE_ITEM_UNIT,
          status: "active",
          tax: normalizeTaxRate(svc.tax),
        });
      });
      return next;
    });
    setShowServicePicker(false);
  };

  const applyTaxToAllLines = (preset) => {
    if (!preset || preset === "mixed") return;
    setLineItems((prev) =>
      prev.map((row) => {
        if (preset === "custom") {
          const keep = taxSelectValue(row.tax) === "custom" ? row.tax : "5";
          return { ...row, tax: keep };
        }
        return { ...row, tax: preset };
      })
    );
  };

  const removeLine = (key) => {
    setLineItems((prev) => prev.filter((i) => i.key !== key));
  };

  const payloadLineItems = () =>
    lineItems.map(({ key, ...rest }) => rest);

  const handleSettleParagon = async () => {
    if (locked) return;
    const badAdd = lineItems.find(
      (i) => i.kind === "additional" && !String(i.name || "").trim()
    );
    if (badAdd) {
      toast.error("Opłata dodatkowa wymaga opisu");
      return;
    }
    if (!lineItems.length) {
      toast.error("Dodaj co najmniej jedną pozycję");
      return;
    }
    setSaving(true);
    try {
      const res = await billingHelper.settlePatient(billId, {
        documentType: "fiscal_receipt",
        paymentMethod,
        amountReceived:
          paymentMethod === "cash" && amountReceived !== ""
            ? toMoney(amountReceived)
            : undefined,
        changeDue: changeDue != null ? changeDue : undefined,
        notes,
        lineItems: payloadLineItems(),
        saleDate: sellDate || undefined,
        settlementDate: issueDate || undefined,
      });
      if (res?.success) {
        toast.success(
          hasLinkedReceipt(bill)
            ? `Zapisano paragon (${res.data?.internalTxnId || res.data?.receiptNumber || "TRX"})`
            : `Rozliczono (paragon). Nr: ${res.data?.receiptNumber || res.data?.internalTxnId || "—"}`
        );
        queryClient.invalidateQueries({ queryKey: queryKeys.billDetail(billId, "settlement") });
        queryClient.invalidateQueries({ queryKey: ["billing-list"] });
        onUpdate?.(res.data);
        onClose?.();
      } else {
        toast.error(res?.message || "Nie udało się rozliczyć");
      }
    } catch (e) {
      toast.error(e?.response?.data?.message || "Nie udało się rozliczyć");
    } finally {
      setSaving(false);
    }
  };

  const handleEditReceipt = () => {
    setReceiptEditing(true);
    setLocked(false);
  };

  const handleIssueInvoiceFromReceipt = () => {
    setFromReceiptInvoice(true);
    setReceiptEditing(false);
    setLocked(false);
    setDocumentType("invoice");
    setIssueDate(toDateInput(new Date()));
    const visit = appointmentYmd(bill);
    if (visit) setSellDate(visit);
  };

  const handleIssueInvoice = async () => {
    if (locked) return;
    const badAdd = lineItems.find(
      (i) => i.kind === "additional" && !String(i.name || "").trim()
    );
    if (badAdd) {
      toast.error("Opłata dodatkowa wymaga opisu");
      return;
    }
    if (!buyer.name?.trim()) {
      toast.error("Podaj dane nabywcy");
      return;
    }
    setSaving(true);
    try {
    const paidNow = paymentDueKind === "immediate";
    const cashReceived =
      paymentMethod === "cash"
        ? toMoney(amountReceived === "" ? total : amountReceived)
        : undefined;

      const res = await billingHelper.issueInvoice(billId, {
        fromReceipt: hasLinkedReceipt(bill) || fromReceiptInvoice,
        number: invoiceNumberEditing ? String(invoiceNumber || "").trim() : "",
        place,
        issueDate,
        sellDate,
        paymentDueKind,
        paymentDueDate: paymentDueKind === "other" ? paymentDueDate : undefined,
        paymentType: paymentMethod,
        buyer,
        recipientName: String(recipientName || "").trim(),
        issuerName: String(issuerName || "").trim(),
        vatExemptionText: showVatExemptionField ? vatExemptionText : "",
        paidAmount: paidNow ? total : 0,
        amountReceived: cashReceived,
        lineItems: payloadLineItems(),
        positions: invoicePositions,
        notes,
        paymentMethod,
      });

      if (res?.success) {
        const pdfReady = Boolean(res.data?.invoiceUrl);
        if (pdfReady) {
          toast.success(`Faktura ${res.data?.number} wystawiona`);
        } else {
          toast.warning(
            `Faktura ${res.data?.number} wystawiona, ale PDF nie został wygenerowany. Kliknij „Generuj PDF”.`
          );
        }
        setLocked(true);
        setIssuedNumber(res.data?.number || "");
        setIssuedPdfUrl(res.data?.invoiceUrl || null);
        queryClient.invalidateQueries({ queryKey: queryKeys.billDetail(billId, "settlement") });
        queryClient.invalidateQueries({ queryKey: ["billing-list"] });
        onUpdate?.(res.data);
      } else {
        toast.error(res?.message || "Nie udało się wystawić faktury");
      }
    } catch (e) {
      toast.error(e?.response?.data?.message || "Nie udało się wystawić faktury");
    } finally {
      setSaving(false);
    }
  };

  const handleGeneratePdf = async () => {
    if (!billId) return;
    setPdfGenerating(true);
    try {
      const res = await billingHelper.generateInvoice(billId);
      if (res?.success && res.data?.invoiceUrl) {
        setIssuedPdfUrl(res.data.invoiceUrl);
        toast.success("PDF faktury wygenerowany");
        queryClient.invalidateQueries({ queryKey: queryKeys.billDetail(billId, "settlement") });
      } else {
        toast.error(res?.message || "Nie udało się wygenerować PDF");
      }
    } catch (e) {
      toast.error(
        e?.response?.data?.message ||
          e?.response?.data?.error ||
          "Nie udało się wygenerować PDF"
      );
    } finally {
      setPdfGenerating(false);
    }
  };

  const openPdf = async () => {
    if (!billId) return;
    try {
      await billingHelper.openInvoicePdf(billId, issuedPdfUrl);
    } catch (e) {
      toast.error("Nie udało się otworzyć PDF");
    }
  };

  const downloadPdf = async () => {
    try {
      const url = URL.createObjectURL(new Blob([await billingHelper.fetchInvoicePdfBlob(billId)], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `faktura_${String(issuedNumber || "cm7").replace(/\//g, "_")}.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (_) {
      toast.error("Nie udało się pobrać faktury");
    }
  };

  const printPdf = async () => {
    if (!issuedPdfUrl || !billId) return;
    try {
      await billingHelper.printInvoicePdf(billId, issuedPdfUrl);
    } catch (_) {
      toast.error("Nie udało się otworzyć okna drukowania");
    }
  };

  if (!isOpen) return null;

  const apt = bill?.appointment;
  const name = patientName(bill?.patient);

  return (
    <>
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-lg w-full max-w-5xl max-h-[92vh] flex flex-col relative">
        {(isLoading || (isFetching && !bill) || saving) && <LoaderOverlay />}

        <div className="flex justify-between items-start border-b p-4 gap-3">
          <div>
            <h3 className="text-lg font-semibold text-gray-900">
              Rozliczenie pacjenta: {name}
            </h3>
            {bill && (
              <p className="text-sm text-gray-500 mt-1">
                {apt?.date
                  ? new Date(apt.date).toLocaleDateString("pl-PL")
                  : "—"}
                {apt?.startTime ? ` · ${apt.startTime}` : ""}
                {` · ${doctorName(apt)}`}
                {apt?.status ? ` · ${translateStatus(apt.status)}` : ""}
                {headerDocumentLabel(bill, issuedNumber)
                  ? ` · ${headerDocumentLabel(bill, issuedNumber)}`
                  : ""}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600"
            aria-label="Zamknij"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          {/* Document type */}
          <section className="border border-gray-200 rounded-lg p-4">
            <h4 className="font-medium mb-3">Typ dokumentu</h4>
            {hasLinkedReceipt(bill) || fromReceiptInvoice ? (
              <div className="text-sm text-gray-700 space-y-1">
                <p>
                  {fromReceiptInvoice || documentType === "invoice"
                    ? "Faktura do istniejącego paragonu"
                    : "Paragon fiskalny (zapisany)"}
                </p>
                {bill?.internalTxnId && (
                  <p className="text-xs text-gray-500">
                    Nr TRX: {bill.internalTxnId}
                    {trxSecondaryNumber ? ` · ${trxSecondaryNumber}` : ""}
                  </p>
                )}
                {invoiceFromReceiptNote && (
                  <p className="text-sm text-teal-800 bg-teal-50 border border-teal-100 rounded-md px-3 py-2 mt-2">
                    {invoiceFromReceiptNote}
                  </p>
                )}
                {locked && isSettledReceiptView(bill) && (
                  <p className="text-xs text-amber-700 mt-2">
                    Dokument zamknięty. Użyj „Edytuj paragon” albo „Wystaw fakturę z paragonu”.
                  </p>
                )}
              </div>
            ) : (
              <>
            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="documentType"
                  disabled={locked}
                  checked={documentType === "fiscal_receipt"}
                  onChange={() => setDocumentType("fiscal_receipt")}
                />
                <span>Paragon fiskalny (domyślny)</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="documentType"
                  disabled={locked}
                  checked={documentType === "invoice"}
                  onChange={() => setDocumentType("invoice")}
                />
                <span>Faktura</span>
              </label>
            </div>
            {documentType === "fiscal_receipt" && (
              <p className="text-xs text-gray-500 mt-2">
                Zapisze płatność i wewnętrzne ID TRX. Paragon drukujesz na kasie fiskalnej — bez PDF i numeru faktury.
              </p>
            )}
            {documentType === "invoice" && (
              <p className="text-xs text-gray-500 mt-2">
                Domyślna stawka to ZW. Możesz zmienić ją na 8%, 23% lub inną — podstawa zwolnienia jest wtedy ukrywana.
              </p>
            )}
              </>
            )}
          </section>

          {/* Line items */}
          <section>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h4 className="font-medium text-gray-800">Pozycje</h4>
              <div className="flex flex-wrap items-center gap-2">
                {!locked && (
                  <label className="inline-flex items-center gap-2 text-sm text-gray-600">
                    <span className="text-xs text-gray-500">Stawka VAT (wszystkie):</span>
                    <select
                      className="px-2 py-1 border rounded-md text-sm bg-white"
                      value={documentVatSelect === "mixed" ? "" : documentVatSelect}
                      onChange={(e) => applyTaxToAllLines(e.target.value)}
                    >
                      {documentVatSelect === "mixed" && (
                        <option value="" disabled>
                          Różne…
                        </option>
                      )}
                      {VAT_RATE_PRESETS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                      <option value="custom">Inna…</option>
                    </select>
                  </label>
                )}
                {!locked && (
                  <>
                  <button
                    type="button"
                    onClick={() => setShowServicePicker(true)}
                    className="inline-flex items-center gap-1 text-sm text-teal-700 hover:text-teal-900"
                  >
                    <Plus size={16} />
                    Dodaj usługi z listy
                  </button>
                  <button
                    type="button"
                    onClick={addAdditionalCharge}
                    className="inline-flex items-center gap-1 text-sm text-teal-700 hover:text-teal-900"
                  >
                    <Plus size={16} />
                    Dodaj opłatę dodatkową
                  </button>
                  </>
                )}
              </div>
            </div>
            <div className="space-y-3">
              {lineItems.map((item) => (
                <div
                  key={item.key}
                  className="border border-gray-200 rounded-lg p-3 grid grid-cols-1 md:grid-cols-12 gap-2 items-end"
                >
                  <div className="md:col-span-2">
                    <label className="text-xs text-gray-500">Nazwa</label>
                    <input
                      type="text"
                      disabled={locked || item.kind === "service"}
                      value={item.name}
                      onChange={(e) => updateLine(item.key, { name: e.target.value })}
                      className="w-full mt-0.5 px-2 py-1.5 border rounded-md text-sm disabled:bg-gray-50"
                      placeholder={
                        item.kind === "additional" ? "Opis opłaty (wymagany)" : ""
                      }
                    />
                  </div>
                  <div className="md:col-span-1">
                    <label className="text-xs text-gray-500">J.m.</label>
                    <select
                      disabled={locked}
                      value={normalizeLineItemUnit(item.unit)}
                      onChange={(e) => updateLine(item.key, { unit: e.target.value })}
                      className="w-full mt-0.5 px-1 py-1.5 border rounded-md text-sm disabled:bg-gray-50"
                      title="Jednostka miary"
                    >
                      {!LINE_ITEM_UNITS.includes(normalizeLineItemUnit(item.unit)) && item.unit && (
                        <option value={item.unit}>{item.unit}</option>
                      )}
                      {LINE_ITEM_UNITS.map((unit) => (
                        <option key={unit} value={unit}>
                          {unit}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <label className="text-xs text-gray-500">Cena bazowa</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={locked}
                      value={item.basePrice}
                      onChange={(e) =>
                        updateLine(item.key, { basePrice: toMoney(e.target.value) })
                      }
                      className="w-full mt-0.5 px-2 py-1.5 border rounded-md text-sm disabled:bg-gray-50"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="text-xs text-gray-500">Rabat</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={locked}
                      value={item.discount}
                      onChange={(e) =>
                        updateLine(item.key, { discount: toMoney(e.target.value) })
                      }
                      className="w-full mt-0.5 px-2 py-1.5 border rounded-md text-sm disabled:bg-gray-50"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="text-xs text-gray-500">Powód rabatu</label>
                    <input
                      type="text"
                      disabled={locked}
                      value={item.discountReason}
                      onChange={(e) =>
                        updateLine(item.key, { discountReason: e.target.value })
                      }
                      className="w-full mt-0.5 px-2 py-1.5 border rounded-md text-sm disabled:bg-gray-50"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="text-xs text-gray-500">Stawka VAT</label>
                    <div className="flex gap-1 mt-0.5">
                      <select
                        disabled={locked}
                        value={taxSelectValue(item.tax)}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === "custom") {
                            const current = taxSelectValue(item.tax);
                            updateLine(item.key, {
                              tax:
                                current === "custom"
                                  ? normalizeTaxRate(item.tax)
                                  : "5",
                            });
                          } else {
                            updateLine(item.key, { tax: v });
                          }
                        }}
                        className="w-full px-2 py-1.5 border rounded-md text-sm disabled:bg-gray-50"
                      >
                        {VAT_RATE_PRESETS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                        <option value="custom">Inna…</option>
                      </select>
                    </div>
                    {taxSelectValue(item.tax) === "custom" && (
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        disabled={locked}
                        value={normalizeTaxRate(item.tax) === "zw" ? "" : item.tax}
                        onChange={(e) =>
                          updateLine(item.key, { tax: e.target.value })
                        }
                        placeholder="%"
                        className="w-full mt-1 px-2 py-1 border rounded-md text-sm disabled:bg-gray-50"
                      />
                    )}
                  </div>
                  <div className="md:col-span-1 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs text-gray-500">Suma</div>
                      <div className="font-semibold text-sm">{toMoney(item.finalPrice).toFixed(2)}</div>
                    </div>
                    {!locked && (
                      <button
                        type="button"
                        onClick={() => removeLine(item.key)}
                        className="text-red-500 hover:text-red-700"
                        title="Usuń pozycję"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {!lineItems.length && (
                <p className="text-sm text-gray-500 text-center py-4">Brak pozycji</p>
              )}
            </div>
            <div className="mt-3 flex justify-end pr-10 md:pr-20 text-base font-semibold">
              Razem: {total.toFixed(2)} zł
            </div>
          </section>

          {/* Payment */}
          <section className="border border-gray-200 rounded-lg p-4 space-y-3">
            <h4 className="font-medium">Płatność</h4>
            {documentType === "fiscal_receipt" && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-500">Data sprzedaży / usługi</label>
                  <input
                    type="date"
                    disabled={locked}
                    value={sellDate}
                    onChange={(e) => setSellDate(e.target.value)}
                    className="w-full mt-0.5 px-2 py-2 border rounded-md text-sm disabled:bg-gray-50"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    Domyślnie data wizyty.
                  </p>
                </div>
                <div>
                  <label className="text-xs text-gray-500">Data wystawienia dokumentu</label>
                  <input
                    type="date"
                    disabled={locked}
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="w-full mt-0.5 px-2 py-2 border rounded-md text-sm disabled:bg-gray-50"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    Data paragonu na kasie. Domyślnie data wizyty — zmień, jeśli wydruk był innego dnia.
                  </p>
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-gray-500">Metoda</label>
                <select
                  disabled={locked}
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full mt-0.5 px-2 py-2 border rounded-md text-sm disabled:bg-gray-50"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              {paymentMethod === "cash" && (
                <div>
                  <label className="text-xs text-gray-500">Otrzymano (gotówka)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={locked}
                    value={amountReceived}
                    onChange={(e) => setAmountReceived(e.target.value)}
                    className="w-full mt-0.5 px-2 py-2 border rounded-md text-sm disabled:bg-gray-50"
                    placeholder="0.00"
                  />
                  {changeDue != null && (
                    <p className="text-sm text-teal-700 mt-1">
                      Reszta do wydania: <strong>{changeDue.toFixed(2)} zł</strong>
                    </p>
                  )}
                </div>
              )}
            </div>
            <div>
              <label className="text-xs text-gray-500">Notatki</label>
              <textarea
                disabled={locked}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                className="w-full mt-0.5 px-2 py-2 border rounded-md text-sm disabled:bg-gray-50"
              />
            </div>
          </section>

          {/* Invoice form */}
          {documentType === "invoice" && (
            <section className="border border-teal-200 bg-teal-50/40 rounded-lg p-4 space-y-4">
              <h4 className="font-medium text-teal-900">Faktura — dane dokumentu</h4>
              <p className="text-xs text-gray-600">
                Dane faktury są niezależne od karty pacjenta / wizyty. Po wystawieniu fakturę może poprawić administrator („Podgląd faktury” → „Edytuj”).
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs text-gray-500">Numer (N/MM/RRRR)</label>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <input
                      type="text"
                      readOnly={!invoiceNumberEditing || locked}
                      disabled={locked}
                      value={invoiceNumber}
                      onChange={(e) => setInvoiceNumber(e.target.value)}
                      placeholder="np. 6/09/2026"
                      className={`flex-1 px-2 py-1.5 border rounded-md text-sm disabled:bg-gray-50 ${
                        invoiceNumberEditing && !locked
                          ? "bg-white"
                          : "bg-gray-50 text-gray-800"
                      }`}
                    />
                    {!locked && !invoiceNumberEditing && (
                      <button
                        type="button"
                        onClick={() => setInvoiceNumberEditing(true)}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-1.5 text-xs text-teal-700 border border-teal-200 rounded-md hover:bg-teal-50"
                        title="Edytuj numer"
                      >
                        <Pencil size={14} />
                        Edytuj numer
                      </button>
                    )}
                    {!locked && invoiceNumberEditing && (
                      <button
                        type="button"
                        onClick={() => {
                          setInvoiceNumberEditing(false);
                          setInvoiceNumber(suggestedInvoiceNumberRef.current || "");
                        }}
                        className="shrink-0 px-2 py-1.5 text-xs text-gray-600 border border-gray-200 rounded-md hover:bg-gray-50"
                      >
                        Kolejny
                      </button>
                    )}
                  </div>
                  {!locked && (
                    <p className="text-[11px] text-gray-500 mt-1">
                      {invoiceNumberEditing
                        ? "Wpisz własny numer (N/MM/RRRR). „Kolejny” wraca do automatycznego podglądu."
                        : "Kolejny numer w miesiącu. Kliknij „Edytuj numer”, jeśli ma być inny."}
                    </p>
                  )}
                </div>
                <div>
                  <label className="text-xs text-gray-500">Miejsce</label>
                  <input
                    type="text"
                    disabled={locked}
                    value={place}
                    onChange={(e) => setPlace(e.target.value)}
                    className="w-full mt-0.5 px-2 py-1.5 border rounded-md text-sm bg-white disabled:bg-gray-50"
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-500">Data wystawienia</label>
                  <input
                    type="date"
                    disabled={locked}
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="w-full mt-0.5 px-2 py-1.5 border rounded-md text-sm bg-white disabled:bg-gray-50"
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-500">Data sprzedaży</label>
                  <input
                    type="date"
                    disabled={locked}
                    value={sellDate}
                    onChange={(e) => setSellDate(e.target.value)}
                    className="w-full mt-0.5 px-2 py-1.5 border rounded-md text-sm bg-white disabled:bg-gray-50"
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-500">Termin płatności</label>
                  <select
                    disabled={locked}
                    value={paymentDueKind}
                    onChange={(e) => setPaymentDueKind(e.target.value)}
                    className="w-full mt-0.5 px-2 py-1.5 border rounded-md text-sm bg-white disabled:bg-gray-50"
                  >
                    <option value="immediate">Natychmiast (zapłacono)</option>
                    <option value="7">7 dni</option>
                    <option value="14">14 dni</option>
                    <option value="other">Inna data</option>
                  </select>
                </div>
                {paymentDueKind === "other" && (
                  <div>
                    <label className="text-xs text-gray-500">Data płatności</label>
                    <input
                      type="date"
                      disabled={locked}
                      value={paymentDueDate}
                      onChange={(e) => setPaymentDueDate(e.target.value)}
                      className="w-full mt-0.5 px-2 py-1.5 border rounded-md text-sm bg-white disabled:bg-gray-50"
                    />
                  </div>
                )}
                <div>
                  <label className="text-xs text-gray-500">Stawka VAT</label>
                  <select
                    disabled={locked}
                    value={documentVatSelect}
                    onChange={(e) => applyTaxToAllLines(e.target.value)}
                    className="w-full mt-0.5 px-2 py-1.5 border rounded-md text-sm bg-white disabled:bg-gray-50"
                  >
                    {documentVatSelect === "mixed" && (
                      <option value="mixed" disabled>
                        Różne stawki
                      </option>
                    )}
                    {VAT_RATE_PRESETS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                    <option value="custom">Inna…</option>
                  </select>
                  {documentVatSelect === "custom" && (
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      disabled={locked}
                      value={documentCustomVat}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === "") return;
                        applyTaxToAllLines(raw);
                      }}
                      placeholder="np. 5"
                      className="w-full mt-1 px-2 py-1.5 border rounded-md text-sm bg-white disabled:bg-gray-50"
                    />
                  )}
                  <p className="text-xs text-gray-500 mt-1">
                    Domyślnie ZW. 8% / 23% / inna stawka — bez podstawy zwolnienia.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white border rounded-md p-3">
                  <div className="text-xs font-semibold uppercase text-gray-500 mb-2">
                    Sprzedawca (stały)
                  </div>
                  <div className="text-sm space-y-0.5 text-gray-700">
                    <div className="font-medium">{SELLER_READONLY.name}</div>
                    <div>{SELLER_READONLY.street}</div>
                    <div>
                      {SELLER_READONLY.postCode} {SELLER_READONLY.city}
                    </div>
                    <div>NIP: {SELLER_READONLY.taxNo}</div>
                    <div>REGON: {SELLER_READONLY.regon}</div>
                    <div>KRS: {SELLER_READONLY.krs}</div>
                  </div>
                </div>
                <div className="bg-white border rounded-md p-3 space-y-2">
                  <div className="text-xs font-semibold uppercase text-gray-500">
                    Nabywca (edytowalny na fakturze)
                  </div>
                  {[
                    ["name", "Imię i nazwisko / nazwa"],
                    ["street", "Ulica"],
                    ["postCode", "Kod pocztowy"],
                    ["city", "Miasto"],
                    ["taxNo", "NIP (opcjonalnie)"],
                    ["email", "E-mail"],
                    ["phone", "Telefon"],
                  ].map(([field, label]) => (
                    <div key={field}>
                      <label className="text-xs text-gray-500">{label}</label>
                      <input
                        type="text"
                        disabled={locked}
                        value={buyer[field] || ""}
                        onChange={(e) =>
                          setBuyer((b) => ({ ...b, [field]: e.target.value }))
                        }
                        className="w-full mt-0.5 px-2 py-1.5 border rounded-md text-sm disabled:bg-gray-50"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {showVatExemptionField && (
              <div>
                <label className="text-xs text-gray-500">Tekst zwolnienia VAT (ZW)</label>
                <textarea
                  disabled={locked}
                  value={vatExemptionText}
                  onChange={(e) => setVatExemptionText(e.target.value)}
                  rows={2}
                  className="w-full mt-0.5 px-2 py-1.5 border rounded-md text-sm bg-white disabled:bg-gray-50"
                />
                <p className="text-xs text-gray-500 mt-1">
                  Wymagane tylko przy stawce ZW. Przy 8% lub 23% pole jest ukrywane.
                </p>
              </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-500">
                    Imię i nazwisko odbiorcy (opcjonalnie)
                  </label>
                  <input
                    type="text"
                    disabled={locked}
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="Wprowadź imię i nazwisko"
                    className="w-full mt-0.5 px-2 py-1.5 border rounded-md text-sm bg-white disabled:bg-gray-50"
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-500">
                    Imię i nazwisko wystawcy (opcjonalnie)
                  </label>
                  <div className="mt-0.5 flex gap-2">
                    <input
                      type="text"
                      disabled={locked}
                      value={issuerName}
                      onChange={(e) => setIssuerName(e.target.value)}
                      placeholder="Puste — wpisz ręcznie lub wstaw z konta"
                      className="w-full px-2 py-1.5 border rounded-md text-sm bg-white disabled:bg-gray-50"
                    />
                    <button
                      type="button"
                      disabled={locked || !defaultIssuerName}
                      onClick={() => setIssuerName(defaultIssuerName)}
                      title="Wstaw imię i nazwisko z konta wystawiającego fakturę"
                      className="shrink-0 px-2 py-1.5 border rounded-md text-xs text-teal-700 border-teal-200 hover:bg-teal-50 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Wstaw z konta
                    </button>
                  </div>
                </div>
              </div>

              {locked && (
                <div className="flex flex-wrap gap-2 pt-2 items-center">
                  {!issuedPdfUrl && (
                    <>
                      <p className="text-sm text-amber-700 w-full">
                        PDF nie został wygenerowany przy wystawieniu (Chrome/Cloudinary). Kliknij poniżej, aby wygenerować ponownie.
                      </p>
                      <button
                        type="button"
                        onClick={handleGeneratePdf}
                        disabled={pdfGenerating}
                        className="inline-flex items-center gap-2 px-3 py-2 bg-teal-600 text-white rounded-md text-sm hover:bg-teal-700 disabled:opacity-60"
                      >
                        {pdfGenerating ? (
                          <Loader className="animate-spin" size={16} />
                        ) : (
                          <FileDown size={16} />
                        )}
                        Generuj PDF
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={openPdf}
                    className="inline-flex items-center gap-2 px-3 py-2 bg-white border rounded-md text-sm hover:bg-gray-50 disabled:opacity-50"
                  >
                    <Eye size={16} />
                    Podgląd faktury
                  </button>
                  <button
                    type="button"
                    onClick={printPdf}
                    disabled={!issuedPdfUrl}
                    className="inline-flex items-center gap-2 px-3 py-2 bg-white border rounded-md text-sm hover:bg-gray-50 disabled:opacity-50"
                  >
                    <Printer size={16} />
                    Drukuj
                  </button>
                  {issuedNumber && (
                    <span className="text-sm text-gray-600 self-center">
                      Nr {issuedNumber}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={downloadPdf}
                    className="inline-flex items-center gap-2 px-3 py-2 bg-white border rounded-md text-sm hover:bg-gray-50"
                  >
                    <Download size={16} />
                    Pobierz
                  </button>
                  <button
                    type="button"
                    onClick={() => billingHelper.openInvoicePdf(billId, { email: true })}
                    className="inline-flex items-center gap-2 px-3 py-2 bg-white border rounded-md text-sm hover:bg-gray-50"
                  >
                    <Mail size={16} />
                    Wyślij e-mailem
                  </button>
                  {user?.role === "admin" && (
                    <button
                      type="button"
                      onClick={() => billingHelper.openInvoicePdf(billId, { edit: true })}
                      className="inline-flex items-center gap-2 px-3 py-2 bg-white border rounded-md text-sm hover:bg-gray-50"
                    >
                      <Pencil size={16} />
                      Edytuj
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
        </div>

        <div className="border-t p-4 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border rounded-lg text-sm hover:bg-gray-50"
          >
            {locked ? "Zamknij" : "Anuluj"}
          </button>
          {!locked && documentType === "fiscal_receipt" && (
            <button
              type="button"
              onClick={handleSettleParagon}
              disabled={saving}
              className="px-4 py-2 bg-teal-600 text-white rounded-lg text-sm hover:bg-teal-700 disabled:opacity-60"
            >
              {receiptEditing || hasLinkedReceipt(bill)
                ? "Zapisz paragon"
                : "Rozlicz pacjenta"}
            </button>
          )}
          {locked && isSettledReceiptView(bill) && (
            <>
              <button
                type="button"
                onClick={handleEditReceipt}
                className="inline-flex items-center gap-2 px-4 py-2 border border-teal-600 text-teal-700 rounded-lg text-sm hover:bg-teal-50"
              >
                <Pencil size={16} />
                Edytuj paragon
              </button>
              <button
                type="button"
                onClick={handleIssueInvoiceFromReceipt}
                className="px-4 py-2 bg-teal-600 text-white rounded-lg text-sm hover:bg-teal-700"
              >
                Wystaw fakturę z paragonu
              </button>
            </>
          )}
                {documentType === "invoice" && !locked && (
            <button
              type="button"
              onClick={handleIssueInvoice}
              disabled={saving}
              className="px-4 py-2 bg-teal-600 text-white rounded-lg text-sm hover:bg-teal-700 disabled:opacity-60"
            >
              Wystaw fakturę
            </button>
          )}
        </div>
      </div>
    </div>
    <ServiceSelectionModal
      isOpen={showServicePicker}
      onClose={() => setShowServicePicker(false)}
      onSave={addServicesFromCatalog}
      patientId={bill?.patient?._id || bill?.patient}
      catalogKind="system"
    />
    </>
  );
};

export default PatientSettlementModal;
