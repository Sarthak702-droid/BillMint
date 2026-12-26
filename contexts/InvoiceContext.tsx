"use client";

import { toast } from "@/components/ui/use-toast";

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
import { useEntitlement } from "@/hooks/useEntitlement";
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
import { readSecure, removeSecure, updateSecure, writeSecure } from "@/lib/secureStore";
import { readBusinessProfile } from "@/lib/businessProfile";
import { isProActive, readProState } from "@/lib/proStore";
import {
  parseInvoiceDate,
  type PaymentStatus,
} from "@/lib/invoiceTracker";
import {
  type CloudSyncResult,
  notifyLocalCloudMutation,
  syncCloudNow,
} from "@/lib/cloudSync";
import {
  clearDeletedInvoiceTombstone,
  type CloudRemappedInvoice,
  CLOUD_SYNCED_EVENT,
  LOCAL_DATA_UPDATED_EVENT,
  readCloudSyncMeta,
  recordDeletedInvoiceTombstone,
} from "@/lib/cloudSyncMeta";

// Types
import { ExportTypes, InvoiceType } from "@/types";

const SAVED_INVOICES_KEY = "savedInvoices";

function createClientInvoiceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `inv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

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
  savedInvoicesLoaded: false,
  pdfUrl: null as string | null,
  draftSavedAt: null as number | null,
  draftPending: false,
  cloudSyncStatus: "idle" as "idle" | "syncing" | "synced" | "error",
  lastSyncedAt: null as number | null,
  cloudSyncError: null as string | null,
  syncNow: async (): Promise<CloudSyncResult> => ({
    ok: false,
    error: "Cloud Sync is not initialized.",
  }),
  onFormSubmit: (_values: InvoiceType) => {},
  newInvoice: () => {},
  warmPdfBrowser: () => {},
  generatePdf: async (_data: InvoiceType) => {},
  removeFinalPdf: () => {},
  downloadPdf: () => {},
  printPdf: () => {},
  printInvoiceSheet: () => {},
  previewPdfInTab: () => {},
  saveInvoice: async (): Promise<{ ok: boolean; error?: string }> => ({
    ok: false,
  }),
  deleteInvoice: async (
    _invoiceNumberOrIndex: string | number
  ): Promise<{ ok: boolean; error?: string }> => ({ ok: false }),
  updateInvoiceStatus: async (
    _invoiceNumber: string,
    _status: PaymentStatus,
    _paidAmount?: number
  ): Promise<{ ok: boolean; status?: PaymentStatus; error?: string }> => ({
    ok: false,
  }),
  upsertSavedInvoiceFromServer: async (
    _invoice: InvoiceType,
    _expectedUserId?: string | null
  ): Promise<{ ok: boolean; error?: string }> => ({ ok: false }),
  loadInvoiceIntoForm: (_invoice: InvoiceType) => {},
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

  const { getValues, reset, setValue, watch } = useFormContext<InvoiceType>();

  const [invoicePdf, setInvoicePdf] = useState<Blob>(new Blob());
  const [invoicePdfLoading, setInvoicePdfLoading] = useState<boolean>(false);

  const generateAbortRef = useRef<AbortController | null>(null);
  const pdfEpochRef = useRef<number>(0);


  const [savedInvoices, setSavedInvoices] = useState<InvoiceType[]>([]);
  const [savedInvoicesLoaded, setSavedInvoicesLoaded] = useState(false);
  const {
    capabilities,
    authenticated,
    boundUserId,
    loading: entitlementLoading,
  } = useEntitlement();
  const canCloudSync =
    capabilities.cloud_sync &&
    authenticated &&
    !entitlementLoading &&
    Boolean(boundUserId);
  const activeSyncUserRef = useRef<string | null>(boundUserId ?? null);
  activeSyncUserRef.current = boundUserId ?? null;

  const [cloudSyncStatus, setCloudSyncStatus] = useState<
    "idle" | "syncing" | "synced" | "error"
  >("idle");
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const autoSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedInvoicesMutationSeqRef = useRef(0);

  const reloadSavedInvoices = useCallback(async () => {
    const seq = ++savedInvoicesMutationSeqRef.current;
    const saved = await readSecure<InvoiceType[]>(SAVED_INVOICES_KEY);
    if (seq === savedInvoicesMutationSeqRef.current) {
      setSavedInvoices(Array.isArray(saved) ? saved : []);
      setSavedInvoicesLoaded(true);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const seq = savedInvoicesMutationSeqRef.current;
    readSecure<InvoiceType[]>(SAVED_INVOICES_KEY).then((saved) => {
      if (!active) return;
      if (seq === savedInvoicesMutationSeqRef.current) {
        savedInvoicesMutationSeqRef.current += 1;
        setSavedInvoices(Array.isArray(saved) ? saved : []);
      }
      setSavedInvoicesLoaded(true);
    });
    void readCloudSyncMeta()
      .then((meta) => {
        if (active && meta.lastSyncedAt) {
          setLastSyncedAt(meta.lastSyncedAt);
        }
      })
      .catch(() => {});

    const onCloudSynced = (evt: Event) => {
      if (!active) return;
      const customEvt = evt as CustomEvent<{
        remappedInvoices?: CloudRemappedInvoice[];
      }>;
      const remaps = Array.isArray(customEvt.detail?.remappedInvoices)
        ? customEvt.detail.remappedInvoices
        : [];
      if (remaps.length > 0 && getValues && setValue) {
        const draft = getValues();
        const draftNum = draft?.details?.invoiceNumber?.trim() ?? "";
        const draftRecId = draft?.details?.recurringScheduleId?.trim() ?? "";
        const draftClientId = draft?.details?.clientInvoiceId?.trim() ?? "";
        if (draftNum && !draftRecId) {
          const match = remaps.find(
            (r) =>
              r.fromNumber === draftNum &&
              (!draftClientId || draftClientId === r.clientInvoiceId)
          );
          if (match) {
            setValue("details.invoiceNumber", match.toNumber, {
              shouldDirty: false,
            });
            setValue("details.clientInvoiceId", match.clientInvoiceId, {
              shouldDirty: false,
            });
            if (match.syncCollisionKey) {
              setValue("details.syncCollisionKey", match.syncCollisionKey, {
                shouldDirty: false,
              });
            }
            pdfEpochRef.current += 1;
            generateAbortRef.current?.abort();
            generateAbortRef.current = null;
            setInvoicePdfLoading(false);
            setInvoicePdf(new Blob());
          }
        }
      }
      void reloadSavedInvoices();
    };
    window.addEventListener(CLOUD_SYNCED_EVENT, onCloudSynced);

    return () => {
      active = false;
      window.removeEventListener(CLOUD_SYNCED_EVENT, onCloudSynced);
    };
  }, [reloadSavedInvoices, getValues, setValue]);

  const syncNow = useCallback(async (): Promise<CloudSyncResult> => {
    const expectedUser = boundUserId ?? null;
    if (!canCloudSync || !expectedUser) {
      const err = authenticated
        ? "BillMint Pro plan is required for Cloud Sync."
        : "Sign in with Google to use Cloud Sync.";
      return { ok: false, error: err };
    }
    setCloudSyncStatus("syncing");
    setCloudSyncError(null);
    const result = await syncCloudNow(expectedUser);
    if (activeSyncUserRef.current !== expectedUser) {
      return { ok: false, status: 409, error: "Account changed during sync." };
    }
    if (result.ok) {
      savedInvoicesMutationSeqRef.current += 1;
      setSavedInvoices(result.invoices);
      setLastSyncedAt(result.syncedAt);
      setCloudSyncStatus("synced");
      setCloudSyncError(null);
      const remaps = Array.isArray(result.remappedInvoices)
        ? result.remappedInvoices
        : [];
      if (remaps.length > 0 && getValues && setValue) {
        const draft = getValues();
        const draftNum = draft?.details?.invoiceNumber?.trim() ?? "";
        const draftRecId = draft?.details?.recurringScheduleId?.trim() ?? "";
        const draftClientId = draft?.details?.clientInvoiceId?.trim() ?? "";
        if (draftNum && !draftRecId) {
          const match = remaps.find(
            (r) =>
              r.fromNumber === draftNum &&
              (!draftClientId || draftClientId === r.clientInvoiceId)
          );
          if (match) {
            setValue("details.invoiceNumber", match.toNumber, {
              shouldDirty: false,
            });
            setValue("details.clientInvoiceId", match.clientInvoiceId, {
              shouldDirty: false,
            });
            if (match.syncCollisionKey) {
              setValue("details.syncCollisionKey", match.syncCollisionKey, {
                shouldDirty: false,
              });
            }
            pdfEpochRef.current += 1;
            generateAbortRef.current?.abort();
            generateAbortRef.current = null;
            setInvoicePdfLoading(false);
            setInvoicePdf(new Blob());
          }
        }
      }
    } else {
      setCloudSyncStatus("error");
      setCloudSyncError(result.error);
    }
    return result;
  }, [canCloudSync, authenticated, boundUserId, getValues, setValue]);

  const scheduleCloudSync = useCallback(() => {
    if (!canCloudSync) return;
    if (autoSyncTimerRef.current) clearTimeout(autoSyncTimerRef.current);
    autoSyncTimerRef.current = setTimeout(() => {
      void syncNow();
    }, 1500);
  }, [canCloudSync, syncNow]);

  useEffect(() => {
    if (!canCloudSync || !savedInvoicesLoaded) {
      if (!canCloudSync) {
        setCloudSyncStatus("idle");
        setCloudSyncError(null);
      }
      return;
    }

    void syncNow();

    const onOnline = () => {
      void syncNow();
    };
    const onLocalMutated = () => {
      notifyLocalCloudMutation();
      scheduleCloudSync();
    };

    window.addEventListener("online", onOnline);
    window.addEventListener(LOCAL_DATA_UPDATED_EVENT, onLocalMutated);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener(LOCAL_DATA_UPDATED_EVENT, onLocalMutated);
      if (autoSyncTimerRef.current) clearTimeout(autoSyncTimerRef.current);
    };
  }, [canCloudSync, savedInvoicesLoaded, syncNow, scheduleCloudSync]);

  const warmedBrowserRef = useRef(false);

  const warmPdfBrowser = useCallback(() => {
    // Only warm Chromium once per session in production on explicit user intent
    // (hover/focus/click on Download PDF), rather than on every page load.
    if (process.env.NODE_ENV !== "production" || warmedBrowserRef.current) return;
    warmedBrowserRef.current = true;
    fetch(WARM_BROWSER_API).catch(() => {
      warmedBrowserRef.current = false;
    });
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
    pdfEpochRef.current += 1;
    generateAbortRef.current?.abort();
    generateAbortRef.current = null;
    setInvoicePdfLoading(false);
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
      const epoch = ++pdfEpochRef.current;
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

        // Infra Cost Control: Free tier uses instant zero-cost browser A4 Save-as-PDF
        // styled via @media print CSS. Server Chromium PDF is reserved for Pro/Agency.
        if (!hideWatermark) {
          clearTimeout(timeoutId);
          if (generateAbortRef.current === controller) {
            generateAbortRef.current = null;
            setInvoicePdfLoading(false);
          }
          toast({
            title: "Choose “Save as PDF” to download free",
            description:
              "Instant A4 export with zero server cost. Upgrade to Pro for 1-click watermark-free Cloud PDFs.",
          });
          printInvoiceSheet();
          return;
        }

        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        const proState = await readProState().catch(() => null);
        if (proState?.licenseKey) {
          headers["x-billmint-license"] = proState.licenseKey;
        }
        const response = await fetch(
          `${GENERATE_PDF_API}?locale=${locale}&hideWatermark=1`,
          {
            method: "POST",
            headers,
            body: JSON.stringify(data),
            signal: controller.signal,
          }
        );

        if (response.status === 402) {
          toast({
            title: "Choose “Save as PDF” to download free",
            description:
              "Server PDF rendering is reserved for Pro/Agency plans.",
          });
          printInvoiceSheet();
          return;
        }

        if (!response.ok) {
          throw new Error(
            `PDF generation failed with status ${response.status}`
          );
        }

        const result = await response.blob();
        if (pdfEpochRef.current !== epoch) return;
        setInvoicePdf(result);

        if (result.size > 0) {
          pdfGenerationSuccess();
        }
      } catch (err) {
        if (
          pdfEpochRef.current !== epoch ||
          ((err as Error)?.name === "AbortError" && !timedOut)
        ) {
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

  const saveInvoice = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
  }> => {
    if (!getValues) return { ok: false, error: "Form is not ready." };

    // Capture and clone form values immediately when saveInvoice is called so
    // an active form change while queued cannot redirect the save.
    const rawValues = getValues();
    const captured: InvoiceType = JSON.parse(JSON.stringify(rawValues));
    if (!captured.details?.invoiceNumber?.trim()) {
      return {
        ok: false,
        error: "Add an invoice number before saving.",
      };
    }

    const updatedDate = new Date().toLocaleDateString(
      "en-US",
      SHORT_DATE_OPTIONS
    );
    captured.details.updatedAt = updatedDate;
    captured.details.savedAtMs = Date.now();

    let wasExisting = false;
    let reconciledStatus: PaymentStatus = "unpaid";
    let reconciledPaidAmount = 0;
    let reconciledPaidAt = "";
    let reconciledClientInvoiceId = "";
    let reconciledSyncCollisionKey = "";
    let reconciledRecurringScheduleId = "";
    let reconciledInvoiceNumber = "";

    const outcome = await updateSecure<InvoiceType[]>(
      SAVED_INVOICES_KEY,
      (current, exists) => {
        if (exists && !Array.isArray(current)) {
          return {
            ok: false,
            error: "Saved invoices storage format is invalid.",
          };
        }
        const nextInvoices = Array.isArray(current) ? [...current] : [];
        const formValues: InvoiceType = JSON.parse(JSON.stringify(captured));

        const incomingClientId =
          formValues.details.clientInvoiceId?.trim() ?? "";
        const incomingRecId =
          formValues.details.recurringScheduleId?.trim() ?? "";

        let existingInvoiceIndex = nextInvoices.findIndex(
          (invoice: InvoiceType) =>
            invoice.details.invoiceNumber === formValues.details.invoiceNumber
        );

        if (existingInvoiceIndex !== -1) {
          const candidate = nextInvoices[existingInvoiceIndex];
          const candClientId = candidate.details.clientInvoiceId?.trim() ?? "";
          const candRecId = candidate.details.recurringScheduleId?.trim() ?? "";
          const recurringMismatch = candRecId !== incomingRecId;
          const clientMismatch =
            Boolean(incomingClientId) &&
            Boolean(candClientId) &&
            incomingClientId !== candClientId;

          if (recurringMismatch || clientMismatch) {
            const relocatedIdx = incomingClientId
              ? nextInvoices.findIndex(
                  (inv: InvoiceType) =>
                    (inv.details.clientInvoiceId?.trim() ?? "") ===
                      incomingClientId &&
                    (inv.details.recurringScheduleId?.trim() ?? "") ===
                      incomingRecId
                )
              : -1;
            if (relocatedIdx !== -1) {
              existingInvoiceIndex = relocatedIdx;
              const relocatedNum =
                nextInvoices[relocatedIdx].details.invoiceNumber;
              formValues.details.invoiceNumber = relocatedNum;
              reconciledInvoiceNumber = relocatedNum;
            } else {
              return {
                ok: false,
                error:
                  "This invoice number now belongs to another invoice. Refresh or choose a different invoice number before saving.",
              };
            }
          }
        }

        if (existingInvoiceIndex !== -1) {
          wasExisting = true;
          const prev = nextInvoices[existingInvoiceIndex];
          formValues.details.clientInvoiceId =
            prev.details.clientInvoiceId?.trim() ||
            formValues.details.clientInvoiceId?.trim() ||
            createClientInvoiceId();
          const prevCollisionKey = prev.details.syncCollisionKey?.trim();
          if (prevCollisionKey) {
            formValues.details.syncCollisionKey = prevCollisionKey;
          } else {
            delete formValues.details.syncCollisionKey;
          }
          const prevStatus =
            prev.details.paymentStatus ??
            formValues.details.paymentStatus ??
            "unpaid";
          const newTotal = Number(formValues.details.totalAmount ?? 0) || 0;
          const prevTotal = Number(prev.details.totalAmount ?? 0) || 0;
          const rawPrevPaid =
            Number(
              prev.details.paidAmount ?? formValues.details.paidAmount ?? 0
            ) || 0;

          const prevCurrency = (prev.details.currency || "INR")
            .trim()
            .toUpperCase();
          const nextCurrency = (formValues.details.currency || "INR")
            .trim()
            .toUpperCase();
          const settledPrevPaid =
            prevStatus === "paid"
              ? rawPrevPaid > 0
                ? rawPrevPaid
                : prevTotal
              : prevStatus === "partial"
                ? rawPrevPaid
                : 0;

          if (
            prevCurrency !== nextCurrency &&
            (prevStatus === "paid" ||
              prevStatus === "partial" ||
              settledPrevPaid > 0)
          ) {
            return {
              ok: false,
              error: `Cannot change currency from ${prevCurrency} to ${nextCurrency} while recorded payments exist. Mark the invoice Unpaid first or save under a new invoice number.`,
            };
          }

          if (prevStatus === "paid") {
            const settledPaid = rawPrevPaid > 0 ? rawPrevPaid : prevTotal;
            if (newTotal > settledPaid) {
              if (settledPaid > 0) {
                formValues.details.paymentStatus = "partial";
                formValues.details.paidAmount = settledPaid;
                formValues.details.paidAt = prev.details.paidAt ?? "";
              } else {
                formValues.details.paymentStatus = "unpaid";
                formValues.details.paidAmount = 0;
                formValues.details.paidAt = "";
              }
            } else {
              formValues.details.paymentStatus = "paid";
              formValues.details.paidAmount = newTotal;
              formValues.details.paidAt = prev.details.paidAt ?? "";
            }
          } else if (prevStatus === "partial") {
            const clampedPaid = Math.max(0, Math.min(rawPrevPaid, newTotal));
            if (clampedPaid >= newTotal && newTotal > 0) {
              formValues.details.paymentStatus = "paid";
              formValues.details.paidAmount = newTotal;
            } else if (clampedPaid <= 0) {
              formValues.details.paymentStatus = "unpaid";
              formValues.details.paidAmount = 0;
            } else {
              formValues.details.paymentStatus = "partial";
              formValues.details.paidAmount = clampedPaid;
            }
            formValues.details.paidAt =
              clampedPaid > 0 ? (prev.details.paidAt ?? "") : "";
          } else {
            formValues.details.paymentStatus = prevStatus;
            formValues.details.paidAmount = 0;
            formValues.details.paidAt = "";
          }
          nextInvoices[existingInvoiceIndex] = formValues;
        } else {
          wasExisting = false;
          const existingCid = formValues.details.clientInvoiceId?.trim();
          const cidInUse =
            Boolean(existingCid) &&
            nextInvoices.some(
              (inv) => inv.details?.clientInvoiceId?.trim() === existingCid
            );
          const assignedNewIdentity = !existingCid || cidInUse;
          formValues.details.clientInvoiceId = assignedNewIdentity
            ? createClientInvoiceId()
            : existingCid;
          if (assignedNewIdentity) {
            delete formValues.details.syncCollisionKey;
          }
          formValues.details.paymentStatus =
            formValues.details.paymentStatus ?? "unpaid";
          formValues.details.paidAmount = formValues.details.paidAmount ?? 0;
          formValues.details.paidAt = formValues.details.paidAt ?? "";
          nextInvoices.push(formValues);
        }

        reconciledStatus = formValues.details.paymentStatus ?? "unpaid";
        reconciledPaidAmount = formValues.details.paidAmount ?? 0;
        reconciledPaidAt = formValues.details.paidAt ?? "";
        reconciledClientInvoiceId =
          formValues.details.clientInvoiceId?.trim() ?? "";
        reconciledSyncCollisionKey =
          formValues.details.syncCollisionKey?.trim() ?? "";
        reconciledRecurringScheduleId =
          formValues.details.recurringScheduleId?.trim() ?? "";

        return { ok: true, value: nextInvoices };
      }
    );

    if (!outcome.ok) {
      return { ok: false, error: outcome.error };
    }

    savedInvoicesMutationSeqRef.current += 1;
    setSavedInvoices(outcome.value);
    notifyLocalCloudMutation();
    void clearDeletedInvoiceTombstone(reconciledInvoiceNumber || captured.details.invoiceNumber, {
      recurringScheduleId: reconciledRecurringScheduleId || undefined,
      syncCollisionKey:
        reconciledSyncCollisionKey ||
        (reconciledClientInvoiceId ? `cid:${reconciledClientInvoiceId}` : undefined),
    })
      .catch(() => {})
      .finally(() => {
        scheduleCloudSync();
      });

    // Sync reconciled payment & identity fields back into the still-matching
    // form without clobbering unrelated edits made while persistence was pending.
    if (
      getValues()?.details?.invoiceNumber === captured.details.invoiceNumber
    ) {
      setValue("details.paymentStatus", reconciledStatus, {
        shouldDirty: false,
      });
      setValue("details.paidAmount", reconciledPaidAmount, {
        shouldDirty: false,
      });
      setValue("details.paidAt", reconciledPaidAt, { shouldDirty: false });
      if (reconciledClientInvoiceId) {
        setValue("details.clientInvoiceId", reconciledClientInvoiceId, {
          shouldDirty: false,
        });
      }
      setValue(
        "details.syncCollisionKey",
        reconciledSyncCollisionKey || undefined,
        { shouldDirty: false }
      );
      if (
        reconciledInvoiceNumber &&
        reconciledInvoiceNumber !== captured.details.invoiceNumber
      ) {
        setValue("details.invoiceNumber", reconciledInvoiceNumber, {
          shouldDirty: false,
        });
        pdfEpochRef.current += 1;
        generateAbortRef.current?.abort();
        generateAbortRef.current = null;
        setInvoicePdfLoading(false);
        setInvoicePdf(new Blob());
      }
    }

    if (wasExisting) {
      modifiedInvoiceSuccess();
    } else {
      saveInvoiceSuccess();
    }
    return { ok: true };
  }, [getValues, setValue, modifiedInvoiceSuccess, saveInvoiceSuccess, scheduleCloudSync]);

  const deleteInvoice = useCallback(
    async (
      invoiceNumberOrIndex: string | number
    ): Promise<{ ok: boolean; error?: string }> => {
      let deletedInvoiceNumber = "";
      let deletedSavedAtMs = 0;
      let deletedRecurringScheduleId = "";
      let deletedCollisionKey = "";
      const outcome = await updateSecure<InvoiceType[]>(
        SAVED_INVOICES_KEY,
        (current, exists) => {
          if (exists && !Array.isArray(current)) {
            return {
              ok: false,
              error: "Saved invoices storage format is invalid.",
            };
          }
          const baseList = Array.isArray(current) ? [...current] : [];
          const targetIndex =
            typeof invoiceNumberOrIndex === "string"
              ? baseList.findIndex(
                  (inv) => inv.details.invoiceNumber === invoiceNumberOrIndex
                )
              : invoiceNumberOrIndex;

          if (targetIndex < 0 || targetIndex >= baseList.length) {
            return {
              ok: false,
              error: "Invoice no longer exists in storage.",
            };
          }

          const targetInv = baseList[targetIndex];
          deletedInvoiceNumber = targetInv?.details?.invoiceNumber ?? "";
          deletedSavedAtMs = Number(targetInv?.details?.savedAtMs ?? 0) || 0;
          deletedRecurringScheduleId =
            targetInv?.details?.recurringScheduleId ?? "";
          const targetClientId =
            targetInv?.details?.clientInvoiceId?.trim() ?? "";
          const targetSyncKey =
            targetInv?.details?.syncCollisionKey?.trim() ?? "";
          deletedCollisionKey =
            targetSyncKey || (targetClientId ? `cid:${targetClientId}` : "");
          baseList.splice(targetIndex, 1);
          return { ok: true, value: baseList };
        }
      );

      if (!outcome.ok) {
        return { ok: false, error: outcome.error };
      }

      savedInvoicesMutationSeqRef.current += 1;
      setSavedInvoices(outcome.value);
      notifyLocalCloudMutation();
      if (deletedInvoiceNumber) {
        await recordDeletedInvoiceTombstone(
          deletedInvoiceNumber,
          Math.max(Date.now(), deletedSavedAtMs),
          deletedRecurringScheduleId || undefined,
          deletedCollisionKey || undefined
        ).catch(() => {});
      }
      scheduleCloudSync();
      return { ok: true };
    },
    [scheduleCloudSync]
  );

  const updateInvoiceStatus = useCallback(
    async (
      invoiceNumber: string,
      status: PaymentStatus,
      paidAmount?: number
    ): Promise<{ ok: boolean; status?: PaymentStatus; error?: string }> => {
      let updatedTarget: InvoiceType | null = null;

      const outcome = await updateSecure<InvoiceType[]>(
        SAVED_INVOICES_KEY,
        (current, exists) => {
          if (exists && !Array.isArray(current)) {
            return {
              ok: false,
              error: "Saved invoices storage format is invalid.",
            };
          }
          const baseList = Array.isArray(current) ? [...current] : [];
          const targetIndex = baseList.findIndex(
            (inv) => inv.details.invoiceNumber === invoiceNumber
          );
          if (targetIndex === -1) {
            return {
              ok: false,
              error: "Invoice no longer exists in storage.",
            };
          }

          const target = JSON.parse(
            JSON.stringify(baseList[targetIndex])
          ) as InvoiceType;
          const total = Number(target.details.totalAmount ?? 0) || 0;

          let nextStatus: PaymentStatus = status;
          let nextPaidAmount = 0;
          let nextPaidAt = "";
          if (status === "paid") {
            if (paidAmount !== undefined) {
              const supplied = Number(paidAmount);
              if (!Number.isFinite(supplied) || supplied < 0) {
                return {
                  ok: false,
                  error: "Payment amount must be a valid non-negative number.",
                };
              }
              if (total > 0 && supplied < total) {
                nextStatus = supplied > 0 ? "partial" : "unpaid";
                nextPaidAmount = supplied;
                nextPaidAt = supplied > 0 ? new Date().toISOString() : "";
              } else {
                nextStatus = "paid";
                nextPaidAmount = total;
                nextPaidAt = new Date().toISOString();
              }
            } else {
              nextStatus = "paid";
              nextPaidAmount = total;
              nextPaidAt = new Date().toISOString();
            }
          } else if (status === "partial") {
            const supplied = Number(
              paidAmount ?? target.details.paidAmount ?? 0
            );
            const clamped = Number.isFinite(supplied)
              ? Math.max(0, Math.min(supplied, total))
              : 0;
            if (clamped <= 0) {
              nextStatus = "unpaid";
              nextPaidAmount = 0;
              nextPaidAt = "";
            } else if (total > 0 && clamped >= total) {
              nextStatus = "paid";
              nextPaidAmount = total;
              nextPaidAt = new Date().toISOString();
            } else {
              nextStatus = "partial";
              nextPaidAmount = clamped;
              nextPaidAt = new Date().toISOString();
            }
          }

          target.details.paymentStatus = nextStatus;
          target.details.paidAmount = nextPaidAmount;
          target.details.paidAt = nextPaidAt;
          target.details.updatedAt = new Date().toLocaleDateString(
            "en-US",
            SHORT_DATE_OPTIONS
          );
          target.details.savedAtMs = Date.now();

          baseList[targetIndex] = target;
          updatedTarget = target;
          return { ok: true, value: baseList };
        }
      );

      if (!outcome.ok) {
        return { ok: false, error: outcome.error };
      }

      savedInvoicesMutationSeqRef.current += 1;
      setSavedInvoices(outcome.value);
      notifyLocalCloudMutation();
      scheduleCloudSync();

      if (
        updatedTarget &&
        getValues()?.details?.invoiceNumber ===
          (updatedTarget as InvoiceType).details.invoiceNumber
      ) {
        const synced = updatedTarget as InvoiceType;
        setValue(
          "details.paymentStatus",
          synced.details.paymentStatus ?? "unpaid",
          { shouldDirty: false }
        );
        setValue("details.paidAmount", synced.details.paidAmount ?? 0, {
          shouldDirty: false,
        });
        setValue("details.paidAt", synced.details.paidAt ?? "", {
          shouldDirty: false,
        });
      }

      const actualStatus =
        (updatedTarget as InvoiceType | null)?.details.paymentStatus ?? status;
      return { ok: true, status: actualStatus };
    },
    [getValues, setValue, scheduleCloudSync]
  );

  const upsertSavedInvoiceFromServer = useCallback(
    async (
      invoice: InvoiceType,
      expectedUserId?: string | null
    ): Promise<{ ok: boolean; error?: string }> => {
      const cloned: InvoiceType = JSON.parse(JSON.stringify(invoice));
      const num = cloned.details?.invoiceNumber;
      if (!num || !num.trim()) {
        return { ok: false, error: "Generated invoice is missing an invoice number." };
      }

      const targetUserId =
        expectedUserId !== undefined ? expectedUserId : activeSyncUserRef.current;
      const initialProState = await readProState().catch(() => null);
      const currentActiveUser =
        activeSyncUserRef.current ?? initialProState?.boundUserId ?? null;

      if (
        !targetUserId ||
        currentActiveUser !== targetUserId ||
        (initialProState?.boundUserId &&
          initialProState.boundUserId !== targetUserId)
      ) {
        return {
          ok: false,
          error: "Signed-in account changed before invoice could be saved locally.",
        };
      }

      let wasExisting = false;
      let previousEntry: InvoiceType | null = null;
      let preservedCollisionNumber: string | null = null;
      let preservedClientId: string | null = null;
      let preservedCollisionKey: string | null = null;
      let preservedSavedAtMs = 0;
      let committedInvoiceNumber = num;
      const outcome = await updateSecure<InvoiceType[]>(
        SAVED_INVOICES_KEY,
        (current, exists) => {
          if (activeSyncUserRef.current !== targetUserId) {
            return {
              ok: false,
              error: "Signed-in account changed before invoice could be saved locally.",
            };
          }
          if (exists && !Array.isArray(current)) {
            return {
              ok: false,
              error: "Saved invoices storage format is invalid.",
            };
          }
          const next = Array.isArray(current) ? [...current] : [];
          const incomingRecIdForLookup =
            cloned.details?.recurringScheduleId?.trim() ?? "";
          let idx = next.findIndex(
            (inv) => inv.details.invoiceNumber === num
          );
          if (incomingRecIdForLookup) {
            const exactIdentityIdx = next.findIndex((inv) => {
              const recId = inv.details?.recurringScheduleId?.trim() ?? "";
              if (recId !== incomingRecIdForLookup) return false;
              const invNum = inv.details?.invoiceNumber ?? "";
              return (
                invNum === num ||
                invNum.startsWith(`${num.slice(0, 100)}-SYNC-`)
              );
            });
            if (exactIdentityIdx !== -1) {
              idx = exactIdentityIdx;
            }
          }
          if (idx === -1) {
            wasExisting = false;
            previousEntry = null;
            preservedCollisionNumber = null;
            preservedClientId = null;
            preservedCollisionKey = null;
            preservedSavedAtMs = 0;
            committedInvoiceNumber = num;
            next.unshift(cloned);
          } else {
            const existing = next[idx];
            const existingTs = Number(existing.details?.savedAtMs ?? 0) || 0;
            const incomingTs = Number(cloned.details?.savedAtMs ?? 0) || 0;
            const existingRecId =
              existing.details?.recurringScheduleId?.trim() ?? "";
            const incomingRecId =
              cloned.details?.recurringScheduleId?.trim() ?? "";
            wasExisting = true;
            previousEntry = existing;
            if (!existingRecId && incomingRecId) {
              // Preserve unsynced manual invoice under a collision-safe -SYNC-N
              // number with immutable syncCollisionKey instead of overwriting it.
              const clientId =
                existing.details?.clientInvoiceId?.trim() ||
                createClientInvoiceId();
              const collisionKey =
                existing.details?.syncCollisionKey?.trim() || `cid:${clientId}`;
              const usedNumbers = new Set(
                next.map((inv) => inv.details?.invoiceNumber).filter(Boolean)
              );
              let suffix = 1;
              let remappedNum = `${num.slice(0, 100)}-SYNC-${suffix}`;
              while (usedNumbers.has(remappedNum)) {
                suffix += 1;
                remappedNum = `${num.slice(0, 100)}-SYNC-${suffix}`;
              }
              preservedCollisionNumber = remappedNum;
              preservedClientId = clientId;
              preservedCollisionKey = collisionKey;
              preservedSavedAtMs = existingTs;
              committedInvoiceNumber = num;
              next[idx] = cloned;
              next.push({
                ...existing,
                details: {
                  ...existing.details,
                  invoiceNumber: remappedNum,
                  clientInvoiceId: clientId,
                  syncCollisionKey: collisionKey,
                },
              });
            } else if (
              existingRecId &&
              incomingRecId &&
              existingRecId !== incomingRecId
            ) {
              // Defense in depth: never let two different recurring schedules
              // silently overwrite each other on the same invoice number.
              const usedNumbers = new Set(
                next.map((inv) => inv.details?.invoiceNumber).filter(Boolean)
              );
              let suffix = 1;
              let remappedNum = `${num.slice(0, 100)}-SYNC-${suffix}`;
              while (usedNumbers.has(remappedNum)) {
                suffix += 1;
                remappedNum = `${num.slice(0, 100)}-SYNC-${suffix}`;
              }
              preservedCollisionNumber = remappedNum;
              preservedClientId =
                existing.details?.clientInvoiceId?.trim() || null;
              preservedCollisionKey =
                existing.details?.syncCollisionKey?.trim() || null;
              preservedSavedAtMs = existingTs;
              committedInvoiceNumber = num;
              next[idx] = cloned;
              next.push({
                ...existing,
                details: {
                  ...existing.details,
                  invoiceNumber: remappedNum,
                },
              });
            } else {
              preservedCollisionNumber = null;
              preservedClientId = null;
              preservedCollisionKey = null;
              preservedSavedAtMs = 0;
              const sameOrLocalVersion =
                !existingRecId || existingRecId === incomingRecId;
              if (!(sameOrLocalVersion && existingTs >= incomingTs)) {
                const preservedNum =
                  existingRecId &&
                  existingRecId === incomingRecId &&
                  existing.details?.invoiceNumber &&
                  existing.details.invoiceNumber !== num
                    ? existing.details.invoiceNumber
                    : cloned.details.invoiceNumber;
                committedInvoiceNumber = preservedNum;
                next[idx] =
                  preservedNum === cloned.details.invoiceNumber
                    ? cloned
                    : {
                        ...cloned,
                        details: {
                          ...cloned.details,
                          invoiceNumber: preservedNum,
                        },
                      };
              }
            }
          }
          return { ok: true, value: next };
        }
      );

      if (!outcome.ok) {
        return { ok: false, error: outcome.error };
      }

      const seqAtCommit = ++savedInvoicesMutationSeqRef.current;
      let postProReadFailed = false;
      const postProState = await readProState().catch(() => {
        postProReadFailed = true;
        return null;
      });
      if (
        activeSyncUserRef.current !== targetUserId ||
        (!postProReadFailed && postProState?.boundUserId !== targetUserId)
      ) {
        await updateSecure<InvoiceType[]>(
          SAVED_INVOICES_KEY,
          (current, exists) => {
            if (exists && !Array.isArray(current)) {
              return { ok: false, error: "Invalid storage format." };
            }
            const next = Array.isArray(current) ? [...current] : [];
            const idx = next.findIndex(
              (inv) =>
                inv.details?.invoiceNumber === committedInvoiceNumber &&
                (Number(inv.details?.savedAtMs ?? 0) || 0) ===
                  (Number(cloned.details?.savedAtMs ?? 0) || 0) &&
                (inv.details?.recurringScheduleId?.trim() ?? "") ===
                  (cloned.details?.recurringScheduleId?.trim() ?? "")
            );
            if (preservedCollisionNumber) {
              const pIdx = next.findIndex(
                (inv) =>
                  inv.details?.invoiceNumber === preservedCollisionNumber &&
                  (inv.details?.clientInvoiceId?.trim() ?? "") ===
                    (preservedClientId ?? "") &&
                  (Number(inv.details?.savedAtMs ?? 0) || 0) ===
                    preservedSavedAtMs
              );
              // Only roll back the collision pair when both committed entries are untouched.
              if (idx !== -1 && pIdx !== -1 && wasExisting && previousEntry) {
                next[idx] = previousEntry;
                next.splice(pIdx, 1);
              }
            } else if (idx !== -1) {
              if (wasExisting && previousEntry) {
                next[idx] = previousEntry;
              } else {
                next.splice(idx, 1);
              }
            }
            return { ok: true, value: next };
          }
        ).catch(() => {});
        return {
          ok: false,
          error: "Signed-in account changed before invoice could be saved locally.",
        };
      }

      if (seqAtCommit === savedInvoicesMutationSeqRef.current) {
        setSavedInvoices(outcome.value);
      }
      if (preservedCollisionNumber && preservedClientId && getValues && setValue) {
        const draft = getValues();
        const draftNum = draft?.details?.invoiceNumber?.trim() ?? "";
        const draftRecId = draft?.details?.recurringScheduleId?.trim() ?? "";
        const draftClientId = draft?.details?.clientInvoiceId?.trim() ?? "";
        if (
          draftNum === num &&
          !draftRecId &&
          (!draftClientId || draftClientId === preservedClientId)
        ) {
          setValue("details.invoiceNumber", preservedCollisionNumber, {
            shouldDirty: false,
          });
          setValue("details.clientInvoiceId", preservedClientId, {
            shouldDirty: false,
          });
          if (preservedCollisionKey) {
            setValue("details.syncCollisionKey", preservedCollisionKey, {
              shouldDirty: false,
            });
          }
          pdfEpochRef.current += 1;
          generateAbortRef.current?.abort();
          generateAbortRef.current = null;
          setInvoicePdfLoading(false);
          setInvoicePdf(new Blob());
        }
      }
      if (preservedCollisionNumber) {
        notifyLocalCloudMutation();
        scheduleCloudSync();
      }
      if (seqAtCommit === savedInvoicesMutationSeqRef.current) {
        const clonedClientId = cloned.details?.clientInvoiceId?.trim() ?? "";
        const clonedColKey = cloned.details?.syncCollisionKey?.trim() ?? "";
        void clearDeletedInvoiceTombstone(num, {
          recurringScheduleId:
            cloned.details?.recurringScheduleId?.trim() || undefined,
          syncCollisionKey:
            clonedColKey || (clonedClientId ? `cid:${clonedClientId}` : undefined),
        }).catch(() => {});
      }
      return { ok: true };
    },
    [getValues, setValue, scheduleCloudSync]
  );

  const loadInvoiceIntoForm = useCallback(
    (selectedInvoice: InvoiceType) => {
      if (!selectedInvoice) return;
      pdfEpochRef.current += 1;
      generateAbortRef.current?.abort();
      generateAbortRef.current = null;
      setInvoicePdfLoading(false);
      const cloned = JSON.parse(JSON.stringify(selectedInvoice)) as InvoiceType;
      const revivedInvoiceDate =
        parseInvoiceDate(cloned.details?.invoiceDate) ?? new Date();
      const revivedDueDate =
        parseInvoiceDate(cloned.details?.dueDate) ?? new Date();

      (cloned.details as unknown as { invoiceDate: Date }).invoiceDate =
        revivedInvoiceDate;
      (cloned.details as unknown as { dueDate: Date }).dueDate = revivedDueDate;

      cloned.details.invoiceLogo = cloned.details.invoiceLogo ?? "";
      cloned.details.signature = cloned.details.signature ?? { data: "" };
      cloned.details.paymentStatus = cloned.details.paymentStatus ?? "unpaid";
      cloned.details.paidAmount = cloned.details.paidAmount ?? 0;
      cloned.details.paidAt = cloned.details.paidAt ?? "";

      setInvoicePdf(new Blob());
      reset(cloned);
    },
    [reset]
  );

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
        savedInvoicesLoaded,
        pdfUrl,
        draftSavedAt,
        draftPending,
        cloudSyncStatus,
        lastSyncedAt,
        cloudSyncError,
        syncNow,
        onFormSubmit,
        newInvoice,
        warmPdfBrowser,
        generatePdf,
        removeFinalPdf,
        downloadPdf,
        printPdf,
        printInvoiceSheet,
        previewPdfInTab,
        saveInvoice,
        deleteInvoice,
        updateInvoiceStatus,
        upsertSavedInvoiceFromServer,
        loadInvoiceIntoForm,
        sendPdfToMail,
        exportInvoiceAs,
        importInvoice,
      }}
    >
      {children}
    </InvoiceContext.Provider>
  );
};
