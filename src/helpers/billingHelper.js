import { apiCaller, axiosInstance } from "../utils/axiosInstance";

/** Note when a faktura was issued later from an existing paragon. */
export function invoiceGeneratedFromReceiptNote(bill) {
  const invoiceNo = String(
    bill?.invoiceId || bill?.invoiceSnapshot?.number || ""
  ).trim();
  const receiptNo = String(bill?.receiptNumber || "").trim();
  if (!invoiceNo || !receiptNo) return "";
  const fromReceipt = Boolean(
    bill?.invoiceSnapshot?.issuedFromReceipt || bill?.documentType === "invoice"
  );
  if (!fromReceipt) return "";
  return `Numer faktury ${invoiceNo} został wygenerowany z numeru paragonu ${receiptNo}.`;
}

export const OPEN_INVOICE_EVENT = "cm7-open-invoice";
export const INVOICE_SAVED_EVENT = "cm7-invoice-saved";

/** "Wysłano e-mailem [date, time] na [address]" */
export const sentByEmailText = (sent) =>
  `Wysłano e-mailem ${new Date(sent.at).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })} na ${sent.to}`;

/**
 * Billing helper functions for API interactions
 */
const billingHelper = {
  /**
   * Generate a bill for an appointment
   * @param {string} appointmentId - Appointment ID
   * @param {Object} billData - Bill data with services, amounts, etc.
   * @returns {Promise} - API response
   */
  generateBill: async (appointmentId, billData) => {
    try {
      const response = await apiCaller(
        "POST",
        `/patient-bills/generate/${appointmentId}`,
        billData
      );
      return response.data;
    } catch (error) {
      console.error("Error generating bill:", error);
      throw error;
    }
  },

  /**
   * Get all bills with pagination and filtering
   * @param {Object} options - Query options for pagination, sorting, and filtering
   * @returns {Promise} - API response with bills list and pagination
   */
  getAllBills: async (options = {}) => {
    try {
      const {
        page = 1,
        limit = 10,
        sortBy = "billedAt",
        sortOrder = -1,
        search,
        startDate,
        endDate,
        paymentStatus,
        appointmentId,
        documentType,
      } = options;

      let queryParams = new URLSearchParams({
        page,
        limit,
        sortBy,
        sortOrder
      });

      if (search) queryParams.append("search", search);
      if (startDate) queryParams.append("startDate", startDate);
      if (endDate) queryParams.append("endDate", endDate);
      if (paymentStatus) queryParams.append("paymentStatus", paymentStatus);
      if (appointmentId) queryParams.append("appointmentId", appointmentId);
      if (documentType) queryParams.append("documentType", documentType);


      const response = await apiCaller(
        "GET",
        `/patient-bills/all?${queryParams.toString()}`
      );
      return response.data;
    } catch (error) {
      console.error("Error fetching bills:", error);
      throw error;
    }
  },

  /**
   * Get bills for a specific patient
   * @param {string} patientId - Patient ID
   * @param {Object} options - Pagination options
   * @returns {Promise} - API response with patient's bills
   */
  getPatientBills: async (patientId, options = {}) => {
    try {
      const { page = 1, limit = 10 } = options;
      const queryParams = new URLSearchParams({ page, limit });

      const response = await apiCaller(
        "GET",
        `/patient-bills/patient/${patientId}?${queryParams.toString()}`
      );
      return response.data;
    } catch (error) {
      console.error("Error fetching patient bills:", error);
      throw error;
    }
  },

  /**
   * Get details of a specific bill
   * @param {string} billId - Bill ID
   * @param {{ scope?: 'full' | 'settlement' }} [options]
   * @returns {Promise} - API response with bill details
   */
  getBillDetails: async (billId, options = {}) => {
    try {
      const scope = options.scope || "full";
      const response = await apiCaller(
        "GET",
        `/patient-bills/${billId}?scope=${encodeURIComponent(scope)}`
      );
      return response.data;
    } catch (error) {
      console.error("Error fetching bill details:", error);
      throw error;
    }
  },

  /**
   * Update payment status of a bill
   * @param {string} billId - Bill ID
   * @param {Object} paymentData - Payment status data
   * @returns {Promise} - API response
   */
  updatePaymentStatus: async (billId, paymentData) => {
    try {
      const response = await apiCaller(
        "PATCH",
        `/patient-bills/${billId}/payment-status`,
        paymentData
      );
      return response.data;
    } catch (error) {
      console.error("Error updating payment status:", error);
      throw error;
    }
  },

  /**
   * Delete a bill (soft delete)
   * @param {string} billId - Bill ID
   * @returns {Promise} - API response
   */
  deleteBill: async (billId) => {
    try {
      const response = await apiCaller("DELETE", `/patient-bills/${billId}`);
      return response.data;
    } catch (error) {
      console.error("Error deleting bill:", error);
      throw error;
    }
  },

  /**
   * Generate invoice PDF for a bill
   * @param {string} billId - Bill ID
   * @returns {Promise} - API response with invoice URL
   */
  generateInvoice: async (billId) => {
    try {
      const response = await apiCaller(
        "GET",
        `/patient-bills/${billId}/invoice`
      );
      return response.data;
    } catch (error) {
      console.error("Error generating invoice:", error);
      throw error;
    }
  },

  /**
   * Fetch invoice PDF blob (for auth-protected download URLs).
   */
  fetchInvoicePdfBlob: async (billId) => {
    const response = await axiosInstance.get(
      `/patient-bills/${billId}/invoice/download`,
      { responseType: "blob" }
    );
    return response.data;
  },

  /**
   * Show the invoice in the app's own window (InvoiceDialogHost), never a new tab.
   */
  openInvoicePdf: async (billId, { email = false, edit = false } = {}) => {
    if (!billId) return;
    window.dispatchEvent(new CustomEvent(OPEN_INVOICE_EVENT, { detail: { billId, email: email === true, edit: edit === true } }));
  },

  getInvoiceInfo: async (billId) => {
    const response = await apiCaller("GET", `/patient-bills/${billId}/invoice/info`);
    return response.data.data;
  },

  getInvoiceBuyer: async (patientId) => {
    const response = await apiCaller("GET", `/patient-bills/invoice-buyer/${patientId}`);
    return response.data.data;
  },

  createInvoiceOutsideVisit: async (payload) => {
    const response = await apiCaller("POST", "/patient-bills/invoice-outside-visit", payload);
    return response.data;
  },

  editInvoice: async (billId, payload) => {
    const response = await apiCaller("PUT", `/patient-bills/${billId}/invoice`, payload);
    return response.data;
  },

  previewInvoiceEmail: async (billId, email) => {
    const response = await apiCaller("GET", `/patient-bills/${billId}/invoice/email-preview?email=${encodeURIComponent(email || "")}`);
    return response.data?.data;
  },

  sendInvoiceEmail: async (billId, email) => {
    const response = await apiCaller("POST", `/patient-bills/${billId}/invoice/send-email`, { email });
    return response.data;
  },

  /**
   * Open the system print dialog for the invoice PDF (does not only preview).
   */
  printInvoicePdf: async (billId) => {
    const blob = await billingHelper.fetchInvoicePdfBlob(billId);
    const objectUrl = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
    const iframe = document.createElement("iframe");
    iframe.setAttribute("title", "Druk faktury");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.src = objectUrl;
    document.body.appendChild(iframe);

    const cleanup = () => {
      iframe.remove();
      URL.revokeObjectURL(objectUrl);
    };

    const triggerPrint = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (_) {
        const fallback = window.open(objectUrl, "_blank");
        fallback?.print?.();
      }
    };

    iframe.addEventListener("load", () => {
      setTimeout(triggerPrint, 300);
    });
    // Chrome's PDF viewer often skips iframe load; still try print.
    setTimeout(triggerPrint, 1200);
    setTimeout(cleanup, 120_000);
  },

  /**
   * Suggest next invoice number for a month/year
   */
  suggestInvoiceId: async (month, year) => {
    try {
      const response = await apiCaller("POST", "/api/invoice/generate-for-date", {
        month,
        year,
      });
      const payload = response?.data || {};
      return (
        payload.invoiceId ||
        payload.data?.invoiceId ||
        ""
      );
    } catch (error) {
      console.error("Error suggesting invoice ID:", error);
      return "";
    }
  },

  /**
   * Bulk-mark bills as paid
   */
  bulkUpdatePaymentStatus: async (payload) => {
    try {
      const response = await apiCaller(
        "PATCH",
        "/patient-bills/bulk-payment-status",
        payload
      );
      return response.data;
    } catch (error) {
      console.error("Error bulk updating payment status:", error);
      throw error;
    }
  },

  /**
   * Get billing statistics
   * @param {Object} options - Filter options (startDate, endDate)
   * @returns {Promise} - API response with statistics
   */
  getBillingStatistics: async (options = {}) => {
    try {
      const { startDate, endDate, appointmentId } = options;
      let queryParams = new URLSearchParams();
      
      if (startDate) queryParams.append("startDate", startDate);
      if (endDate) queryParams.append("endDate", endDate);
      if (appointmentId) queryParams.append("appointmentId", appointmentId);

      const response = await apiCaller(
        "GET",
        `/patient-bills/statistics/summary?${queryParams.toString()}`
      );
      return response.data;
    } catch (error) {
      console.error("Error fetching billing statistics:", error);
      throw error;
    }
  },

  /**
   * Update a bill
   * @param {string} billId - Bill ID
   * @param {Object} updateData - Data to update the bill with
   * @returns {Promise} - API response
   */
  updateBill: async (billId, updateData) => {
    try {
      const response = await apiCaller(
        "PUT",
        `/patient-bills/${billId}`,
        updateData
      );
      return response.data;
    } catch (error) {
      console.error("Error updating bill:", error);
      throw error;
    }
  },

  /**
   * Settle patient (paragon or prepare invoice draft)
   */
  settlePatient: async (billId, payload) => {
    try {
      const response = await apiCaller(
        "POST",
        `/patient-bills/${billId}/settle`,
        payload
      );
      return response.data;
    } catch (error) {
      console.error("Error settling patient:", error);
      throw error;
    }
  },

  /**
   * Issue formal Faktura + PDF
   */
  issueInvoice: async (billId, payload) => {
    try {
      const response = await apiCaller(
        "POST",
        `/patient-bills/${billId}/issue-invoice`,
        payload
      );
      return response.data;
    } catch (error) {
      console.error("Error issuing invoice:", error);
      throw error;
    }
  },

  /**
   * Download invoice PDFs for a period as a ZIP archive.
   */
  exportInvoicesZip: async ({ startDate, endDate, search } = {}) => {
    const params = new URLSearchParams();
    if (startDate) params.append("startDate", startDate);
    if (endDate) params.append("endDate", endDate);
    if (search) params.append("search", search);
    const response = await axiosInstance.get(
      `/patient-bills/invoices/export-zip?${params.toString()}`,
      { responseType: "blob" }
    );
    return response;
  },
};

export default billingHelper; 