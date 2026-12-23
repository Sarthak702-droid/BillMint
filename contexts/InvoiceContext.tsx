"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { useRouter } from "next/navigation";

// Next Intl
import { useLocale } from "next-intl";

// RHF
import { useFormContext } from "react-hook-form";

// Hooks
import useToasts from "@/hooks/useToasts";

// Services
import { exportInvoice } from "@/services/invoice/client/exportInvoice";

// Validation
import { InvoiceSchema } from "@/lib/schemas";

// Helpers
import { nextInvoiceNumber } from "@/lib/invoiceNumber";

// Variables
import {
  FORM_DEFAULT_VALUES,
  GENERATE_PDF_API,
  SEND_PDF_API,
  SHORT_DATE_OPTIONS,
  LOCAL_STORAGE_INVOICE_DRAFT_KEY,
  DRAFT_SAVE_DEBOUNCE_MS,
  WARM_BROWSER_API,
} from "@/lib/variables";

// Storage
import { readSecure, removeSecure, writeSecure } from "@/lib/secureStore";
import { readBusinessProfile } from "@/lib/businessProfile";
import { isProActive, readProState } from "@/lib/proStore";

// Types
import { ExportTypes, InvoiceType } from "@/types";

const SAVED_INVOICES_KEY = "savedInvoices";

const sanitizeFilenamePart = (value?: string): string => {
  if (!value) return "";
  return value
    .trim()
    .replace(/[/\\?%*:|"<> ]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
};

const getBillMintPdfFilename = (invoiceNumber?: string): string => {
  const sanitized = sanitizeFilenamePart(invoiceNumber);
  return sanitized ? `BillMint-Invoice-${sanitized}.pdf` : "BillMint-Invoice.pdf";
};

const defaultInvoiceContext = {
  invoicePdf: new Blob(),
  invoicePdfLoading: false,
  savedInvoices: [] as InvoiceType[],
  pdfUrl: null as string | null,
  draftSavedAt: null as number | null,
  draftPending: false,
  onFormSubmit: (_values: InvoiceType) => {},
  newInvoice: () => {},
  generatePdf: async (_data: InvoiceType) => {},
  removeFinalPdf: () => {},
  downloadPdf: () => {},
  printPdf: () => {},
  printInvoiceSheet: () => {},
  previewPdfInTab: () => {},
  saveInvoice: () => {},
  deleteInvoice: (_index: number) => {},
  sendPdfToMail: (_email: string): Promise<void> => Promise.resolve(),
  exportInvoiceAs: (_exportAs: ExportTypes) => {},
  importInvoice: (_file: File) => {},
};

export const InvoiceContext = createContext(defaultInvoiceContext);

export const useInvoiceContext = () => {
  return useContext(InvoiceContext);
};

type InvoiceContextProviderProps = {
  children: React.ReactNode;
};

export const InvoiceContextProvider = ({
  children,
}: InvoiceContextProviderProps) => {
  const router = useRouter();
  const locale = useLocale();

  const {
    newInvoiceSuccess,
    pdfGenerationSuccess,
    saveInvoiceSuccess,
    modifiedInvoiceSuccess,
    sendPdfSuccess,
    sendPdfError,
    pdfGenerationError,
    exportInvoiceError,
    importInvoiceError,
  } = useToasts();

  const { getValues, reset, watch } = useFormContext<InvoiceType>();

  const [invoicePdf, setInvoicePdf] = useState<Blob>(new Blob());
  const [invoicePdfLoading, setInvoicePdfLoading] = useState<boolean>(false);

  const generateAbortRef = useRef<AbortController | null>(null);

  const [savedInvoices, setSavedInvoices] = useState<InvoiceType[]>([]);

  useEffect(() => {
    let active = true;
    readSecure<InvoiceType[]>(SAVED_INVOICES_KEY).then((saved) => {
      if (active) setSavedInvoices(Array.isArray(saved) ? saved : []);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    // Skip auto-warming Chromium in local dev so it doesn't compete with compilation.
    if (process.env.NODE_ENV !== "production") return;

    const controller = new AbortController();
    const warm = () => {
      fetch(WARM_BROWSER_API, { signal: controller.signal }).catch(() => {});
    };

    if (typeof window !== "undefined" && "requestIdleCallback" in window) {
      const id = window.requestIdleCallback(warm, { timeout: 2000 });
      return () => {
        window.cancelIdleCallback(id);
        controller.abort();
      };
    }

    const timer = setTimeout(warm, 2000);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, []);

  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [draftPending, setDraftPending] = useState(false);
  const pendingDraftRef = useRef<unknown>(null);

  const flushDraft = useCallback(() => {
    if (pendingDraftRef.current === null) return;
    const payload = pendingDraftRef.current;
    pendingDraftRef.current = null;

    void writeSecure(LOCAL_STORAGE_INVOICE_DRAFT_KEY, payload).then((ok) => {
      if (ok) setDraftSavedAt(Date.now());
    });

    setDraftPending(false);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    let timer: ReturnType<typeof setTimeout> | null = null;

    const subscription = watch((value) => {
      pendingDraftRef.current = value;
      setDraftPending(true);

      if (timer) clearTimeout(timer);
      timer = setTimeout(flushDraft, DRAFT_SAVE_DEBOUNCE_MS);
    });

    const onHide = () => flushDraft();
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onHide);

    return () => {
      subscription.unsubscribe();
      if (timer) clearTimeout(timer);
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onHide);
      flushDraft();
    };
  }, [watch, flushDraft]);

  useEffect(() => {
    if (invoicePdf.size === 0) return;

    const subscription = watch((_value, { type }) => {
      if (type === "change") setInvoicePdf(new Blob());
    });

    return () => subscription.unsubscribe();
  }, [invoicePdf.size, watch]);

  const [pdfUrl, setPdfUrl] = useState<string | null>(null);

  useEffect(() => {
    if (invoicePdf.size === 0) {
      setPdfUrl(null);
      return;
    }

    const url = window.URL.createObjectURL(invoicePdf);
    setPdfUrl(url);

    return () => window.URL.revokeObjectURL(url);
  }, [invoicePdf]);

  const printInvoiceSheet = useCallback(() => {
    if (typeof window !== "undefined") {
      window.print();
    }
  }, []);

  const onFormSubmit = (data: InvoiceType) => {
    generatePdf(data);
  };

  const newInvoice = () => {
    const nextNumber = nextInvoiceNumber(savedInvoices);
    const baseInvoice = {
      ...FORM_DEFAULT_VALUES,
      details: {
        ...FORM_DEFAULT_VALUES.details,
        invoiceNumber: nextNumber,
      },
    };
    reset(baseInvoice);
    setInvoicePdf(new Blob());

    void removeSecure(LOCAL_STORAGE_INVOICE_DRAFT_KEY);

    void readBusinessProfile().then((profile) => {
      if (!profile) return;
      reset({
        ...baseInvoice,
        sender: {
          ...baseInvoice.sender,
          ...(profile.sender ?? {}),
        },
        details: {
          ...baseInvoice.details,
          documentType:
            profile.defaultDocumentType ?? baseInvoice.details.documentType,
          paymentInformation: {
            ...baseInvoice.details.paymentInformation,
            ...(profile.paymentInformation ?? {}),
          },
        },
      });
    });

    router.refresh();

    newInvoiceSuccess();
  };

  const generatePdf = useCallback(
    async (data: InvoiceType) => {
      generateAbortRef.current?.abort();
      const controller = new AbortController();
      generateAbortRef.current = controller;
      let timedOut = false;
      const timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 25000);

      setInvoicePdfLoading(true);

      try {
        const hideWatermark = await isProActive().catch(() => false);
        const watermarkParam = hideWatermark ? "&hideWatermark=1" : "";
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (hideWatermark) {
          const proState = await readProState().catch(() => null);
          if (proState?.licenseKey) {
            headers["x-billmint-license"] = proState.licenseKey;
          }
        }
        const response = await fetch(
          `${GENERATE_PDF_API}?locale=${locale}${watermarkParam}`,
          {
            method: "POST",
            headers,
            body: JSON.stringify(data),
            signal: controller.signal,
          }
        );

        if (!response.ok) {
          throw new Error(
            `PDF generation failed with status ${response.status}`
          );
        }

        const result = await response.blob();
        setInvoicePdf(result);

        if (result.size > 0) {
          pdfGenerationSuccess();
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError" && !timedOut) {
          return;
        }
        console.error(err);
        pdfGenerationError();
        // Smooth client-side print/save-PDF fallback
        printInvoiceSheet();
      } finally {
        clearTimeout(timeoutId);
        if (generateAbortRef.current === controller) {
          generateAbortRef.current = null;
          setInvoicePdfLoading(false);
        }
      }
    },
    [locale, pdfGenerationError, pdfGenerationSuccess, printInvoiceSheet]
  );

  const removeFinalPdf = () => {
    setInvoicePdf(new Blob());
  };

  const previewPdfInTab = () => {
    if (pdfUrl) {
      window.open(pdfUrl, "_blank");
    }
  };

  const downloadPdf = () => {
    if (invoicePdf instanceof Blob && invoicePdf.size > 0) {
      const url = window.URL.createObjectURL(invoicePdf);
      const a = document.createElement("a");
      a.href = url;
      a.download = getBillMintPdfFilename(getValues()?.details?.invoiceNumber);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    }
  };

  const printPdf = () => {
    if (pdfUrl) {
      const printWindow = window.open(pdfUrl, "_blank");
      if (printWindow) {
        printWindow.onload = () => {
          printWindow.print();
        };
      }
    } else {
      printInvoiceSheet();
    }
  };

  const saveInvoice = async () => {
    if (invoicePdf) {
      if (getValues) {
        const stored = await readSecure<InvoiceType[]>(SAVED_INVOICES_KEY);
        const savedInvoices: InvoiceType[] = Array.isArray(stored)
          ? stored
          : [];

        const updatedDate = new Date().toLocaleDateString(
          "en-US",
          SHORT_DATE_OPTIONS
        );

        const formValues = getValues();
        formValues.details.updatedAt = updatedDate;

        const existingInvoiceIndex = savedInvoices.findIndex(
          (invoice: InvoiceType) => {
            return (
              invoice.details.invoiceNumber === formValues.details.invoiceNumber
            );
          }
        );

        if (existingInvoiceIndex !== -1) {
          savedInvoices[existingInvoiceIndex] = formValues;
          modifiedInvoiceSuccess();
        } else {
          savedInvoices.push(formValues);
          saveInvoiceSuccess();
        }

        await writeSecure(SAVED_INVOICES_KEY, savedInvoices);
        setSavedInvoices(savedInvoices);
      }
    }
  };

  const deleteInvoice = (index: number) => {
    if (index >= 0 && index < savedInvoices.length) {
      const updatedInvoices = [...savedInvoices];
      updatedInvoices.splice(index, 1);
      setSavedInvoices(updatedInvoices);

      void writeSecure(SAVED_INVOICES_KEY, updatedInvoices);
    }
  };

  const sendPdfToMail = (email: string) => {
    const invoiceNumber = getValues().details.invoiceNumber;
    const fd = new FormData();
    fd.append("email", email);
    fd.append("invoicePdf", invoicePdf, getBillMintPdfFilename(invoiceNumber));
    fd.append("invoiceNumber", invoiceNumber);

    return fetch(SEND_PDF_API, {
      method: "POST",
      body: fd,
    })
      .then((res) => {
        if (res.ok) {
          sendPdfSuccess();
        } else {
          sendPdfError({ email, sendPdfToMail });
        }
      })
      .catch((error) => {
        console.log(error);
        sendPdfError({ email, sendPdfToMail });
      });
  };

  const exportInvoiceAs = (exportAs: ExportTypes) => {
    const formValues = getValues();

    exportInvoice(exportAs, formValues).catch((error) => {
      console.error("Error exporting invoice:", error);
      exportInvoiceError();
    });
  };

  const importInvoice = (file: File) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const importedData = JSON.parse(event.target?.result as string);

        if (importedData.details) {
          if (importedData.details.invoiceDate) {
            importedData.details.invoiceDate = new Date(
              importedData.details.invoiceDate
            );
          }
          if (importedData.details.dueDate) {
            importedData.details.dueDate = new Date(
              importedData.details.dueDate
            );
          }
        }

        const validated = InvoiceSchema.safeParse(importedData);
        if (!validated.success) {
          console.error("Invalid invoice file:", validated.error.issues);
          importInvoiceError();
          return;
        }

        reset(importedData);
      } catch (error) {
        console.error("Error parsing JSON file:", error);
        importInvoiceError();
      }
    };
    reader.readAsText(file);
  };

  return (
    <InvoiceContext.Provider
      value={{
        invoicePdf,
        invoicePdfLoading,
        savedInvoices,
        pdfUrl,
        draftSavedAt,
        draftPending,
        onFormSubmit,
        newInvoice,
        generatePdf,
        removeFinalPdf,
        downloadPdf,
        printPdf,
        printInvoiceSheet,
        previewPdfInTab,
        saveInvoice,
        deleteInvoice,
        sendPdfToMail,
        exportInvoiceAs,
        importInvoice,
      }}
    >
      {children}
    </InvoiceContext.Provider>
  );
};
