"use client";

import React, {
  SetStateAction,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

// RHF
import { useFormContext, useWatch } from "react-hook-form";

// Helpers
import { formatPriceToString } from "@/lib/helpers";

// Types
import { InvoiceType, ItemType } from "@/types";

export type TaxBreakdown = {
  taxMode: "intra" | "inter";
  taxableValue: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
};

const defaultTaxBreakdown: TaxBreakdown = {
  taxMode: "intra",
  taxableValue: 0,
  cgstRate: 0,
  cgstAmount: 0,
  sgstRate: 0,
  sgstAmount: 0,
  igstRate: 0,
  igstAmount: 0,
};

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

const defaultChargesContext = {
  discountSwitch: false,
  setDiscountSwitch: (_newValue: boolean) => {},
  taxSwitch: false,
  setTaxSwitch: (_newValue: boolean) => {},
  shippingSwitch: false,
  setShippingSwitch: (_newValue: boolean) => {},
  discountType: "amount",
  setDiscountType: (_newValue: SetStateAction<string>) => {},
  taxType: "percentage",
  setTaxType: (_newValue: SetStateAction<string>) => {},
  shippingType: "amount",
  setShippingType: (_newValue: SetStateAction<string>) => {},
  totalInWordsSwitch: true,
  setTotalInWordsSwitch: (_newValue: boolean) => {},
  currency: "INR",
  documentType: "tax_invoice" as "tax_invoice" | "bill_of_supply",
  taxBreakdown: defaultTaxBreakdown,
  subTotal: 0,
  totalAmount: 0,
  calculateTotal: () => {},
};

export const ChargesContext = createContext(defaultChargesContext);

export const useChargesContext = () => {
  return useContext(ChargesContext);
};

type ChargesContextProps = {
  children: React.ReactNode;
};

export const ChargesContextProvider = ({ children }: ChargesContextProps) => {
  const { control, setValue, getValues } = useFormContext<InvoiceType>();

  // Form Fields
  const itemsArray = useWatch({
    name: `details.items`,
    control,
  });

  const currency =
    useWatch({
      name: `details.currency`,
      control,
    }) || "INR";

  const senderStateCode = useWatch({
    name: `sender.stateCode`,
    control,
  });

  const _receiverStateCode = useWatch({
    name: `receiver.stateCode`,
    control,
  });

  const placeOfSupply = useWatch({
    name: `details.placeOfSupply`,
    control,
  });

  const documentType: "tax_invoice" | "bill_of_supply" =
    useWatch({
      name: `details.documentType`,
      control,
    }) || "tax_invoice";

  const watchedTaxMode: "intra" | "inter" =
    useWatch({
      name: `details.taxMode`,
      control,
    }) || "intra";

  // Charges
  const discount = useWatch({ name: `details.discountDetails`, control }) || {
    amount: 0,
    amountType: "amount",
  };
  const tax = useWatch({ name: `details.taxDetails`, control }) || {
    amount: 0,
    amountType: "percentage",
  };
  const shipping = useWatch({ name: `details.shippingDetails`, control }) || {
    cost: 0,
    costType: "amount",
  };

  // Switch states. On/Off
  const [discountSwitch, setDiscountSwitch] = useState<boolean>(
    discount?.amount ? true : false
  );
  const [taxSwitch, setTaxSwitch] = useState<boolean>(
    tax?.amount ? true : false
  );
  const [shippingSwitch, setShippingSwitch] = useState<boolean>(
    shipping?.cost ? true : false
  );

  const [totalInWordsSwitch, setTotalInWordsSwitch] = useState<boolean>(true);

  // Initial subtotal, total, and GST breakdown
  const [subTotal, setSubTotal] = useState<number>(0);
  const [totalAmount, setTotalAmount] = useState<number>(0);
  const [taxBreakdown, setTaxBreakdown] =
    useState<TaxBreakdown>(defaultTaxBreakdown);

  // Types for discount, tax, and shipping. Amount | Percentage
  const [discountType, setDiscountType] = useState("amount");
  const [taxType, setTaxType] = useState(
    tax?.amountType === "amount" ? "amount" : "percentage"
  );
  const [shippingType, setShippingType] = useState("amount");

  // Auto-set taxMode when sender state code and place of supply are both known
  useEffect(() => {
    if (senderStateCode && placeOfSupply) {
      const derivedMode: "intra" | "inter" =
        senderStateCode === placeOfSupply ? "intra" : "inter";
      if (derivedMode !== watchedTaxMode) {
        setValue("details.taxMode", derivedMode);
      }
    }
  }, [senderStateCode, placeOfSupply, watchedTaxMode, setValue]);

  // When loading invoice, if received values, turn on the switches
  useEffect(() => {
    if (discount?.amount) {
      setDiscountSwitch(true);
    }

    if (tax?.amount) {
      setTaxSwitch(true);
    }

    if (shipping?.cost) {
      setShippingSwitch(true);
    }

    if (discount?.amountType == "amount") {
      setDiscountType("amount");
    } else {
      setDiscountType("percentage");
    }

    if (tax?.amountType == "amount") {
      setTaxType("amount");
    } else {
      setTaxType("percentage");
    }

    if (shipping?.costType == "amount") {
      setShippingType("amount");
    } else {
      setShippingType("percentage");
    }
  }, [discount?.amount, tax?.amount, shipping?.cost]);

  // Check switches, if off set values to zero
  useEffect(() => {
    if (!discountSwitch) {
      setValue("details.discountDetails.amount", 0);
    }

    if (!taxSwitch) {
      setValue("details.taxDetails.amount", 0);
    }

    if (!shippingSwitch) {
      setValue("details.shippingDetails.cost", 0);
    }
  }, [discountSwitch, taxSwitch, shippingSwitch, setValue]);

  /**
   * Calculates the subtotal, GST breakdown (CGST/SGST or IGST), total,
   * and total amount in words on the invoice.
   */
  const calculateTotal = useCallback(() => {
    const safeItems = Array.isArray(itemsArray) ? itemsArray : [];
    const totalSum: number = safeItems.reduce(
      (sum: number, item: ItemType) => sum + (Number(item?.total) || 0),
      0
    );

    setValue("details.subTotal", totalSum);
    setSubTotal(totalSum);

    const discountAmount: number = parseFloat(String(discount?.amount ?? ""));
    const taxAmount: number = parseFloat(String(tax?.amount ?? ""));
    const shippingCost: number = parseFloat(String(shipping?.cost ?? ""));

    let discountAmountType: string = "amount";
    let taxAmountType: string = taxType;
    let shippingCostType: string = "amount";

    let total: number = totalSum;

    if (!isNaN(discountAmount)) {
      if (discountType == "amount") {
        total -= discountAmount;
        discountAmountType = "amount";
      } else {
        total -= total * (discountAmount / 100);
        discountAmountType = "percentage";
      }
      setValue("details.discountDetails.amount", discountAmount);
    }

    const taxableValue = Math.max(0, round2(total));
    const isBillOfSupply = documentType === "bill_of_supply";
    const effectiveTaxMode: "intra" | "inter" =
      senderStateCode && placeOfSupply
        ? senderStateCode === placeOfSupply
          ? "intra"
          : "inter"
        : watchedTaxMode;

    let computedTax = 0;
    let computedRate = 0;

    if (!isNaN(taxAmount)) {
      if (taxType == "amount") {
        taxAmountType = "amount";
        if (!isBillOfSupply) {
          computedTax = Math.max(0, taxAmount);
          total += computedTax;
        }
      } else {
        taxAmountType = "percentage";
        if (!isBillOfSupply) {
          computedRate = Math.max(0, taxAmount);
          computedTax = Math.max(0, total * (computedRate / 100));
          total += computedTax;
        }
      }
      setValue("details.taxDetails.amount", taxAmount);
    }

    if (isBillOfSupply || computedTax === 0) {
      setTaxBreakdown({
        taxMode: effectiveTaxMode,
        taxableValue,
        cgstRate: 0,
        cgstAmount: 0,
        sgstRate: 0,
        sgstAmount: 0,
        igstRate: 0,
        igstAmount: 0,
      });
    } else if (effectiveTaxMode === "intra") {
      const halfTax = round2(computedTax / 2);
      const otherHalfTax = round2(computedTax - halfTax);
      const halfRate = round2(computedRate / 2);
      setTaxBreakdown({
        taxMode: "intra",
        taxableValue,
        cgstRate: halfRate,
        cgstAmount: halfTax,
        sgstRate: halfRate,
        sgstAmount: otherHalfTax,
        igstRate: 0,
        igstAmount: 0,
      });
    } else {
      setTaxBreakdown({
        taxMode: "inter",
        taxableValue,
        cgstRate: 0,
        cgstAmount: 0,
        sgstRate: 0,
        sgstAmount: 0,
        igstRate: round2(computedRate),
        igstAmount: round2(computedTax),
      });
    }

    if (!isNaN(shippingCost)) {
      if (shippingType == "amount") {
        total += shippingCost;
        shippingCostType = "amount";
      } else {
        total += total * (shippingCost / 100);
        shippingCostType = "percentage";
      }
      setValue("details.shippingDetails.cost", shippingCost);
    }

    setTotalAmount(total);

    setValue("details.discountDetails.amountType", discountAmountType);
    setValue("details.taxDetails.amountType", taxAmountType);
    setValue("details.shippingDetails.costType", shippingCostType);

    setValue("details.totalAmount", total);

    if (totalInWordsSwitch) {
      setValue(
        "details.totalAmountInWords",
        formatPriceToString(total, getValues("details.currency") || "INR")
      );
    } else {
      setValue("details.totalAmountInWords", "");
    }
  }, [
    itemsArray,
    discount?.amount,
    tax?.amount,
    shipping?.cost,
    discountType,
    taxType,
    shippingType,
    totalInWordsSwitch,
    currency,
    documentType,
    senderStateCode,
    placeOfSupply,
    watchedTaxMode,
    setValue,
    getValues,
  ]);

  useEffect(() => {
    calculateTotal();
  }, [calculateTotal]);

  const contextValue = useMemo(
    () => ({
      discountSwitch,
      setDiscountSwitch,
      taxSwitch,
      setTaxSwitch,
      shippingSwitch,
      setShippingSwitch,
      discountType,
      setDiscountType,
      taxType,
      setTaxType,
      shippingType,
      setShippingType,
      totalInWordsSwitch,
      setTotalInWordsSwitch,
      currency,
      documentType,
      taxBreakdown,
      subTotal,
      totalAmount,
      calculateTotal,
    }),
    [
      discountSwitch,
      taxSwitch,
      shippingSwitch,
      discountType,
      taxType,
      shippingType,
      totalInWordsSwitch,
      currency,
      documentType,
      taxBreakdown,
      subTotal,
      totalAmount,
      calculateTotal,
    ]
  );

  return (
    <ChargesContext.Provider value={contextValue}>
      {children}
    </ChargesContext.Provider>
  );
};
