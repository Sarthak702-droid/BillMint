"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
    Building2,
    Check,
    Loader2,
    Plus,
    Star,
    Trash2,
    Upload,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import {
    createBrand,
    deleteBrand,
    isSafeRasterLogoDataUrl,
    listBrands,
    MAX_BRAND_LOGO_CHARS,
    updateBrand,
    type BrandProfile,
} from "@/lib/brands";

type BrandsModalProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    expectedUserId: string;
    onApplyBrand?: (brand: BrandProfile) => void;
};

const ALLOWED_LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export default function BrandsModal({
    open,
    onOpenChange,
    expectedUserId,
    onApplyBrand,
}: BrandsModalProps) {
    const { toast } = useToast();
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [brands, setBrands] = useState<BrandProfile[]>([]);

    const [name, setName] = useState("");
    const [gstin, setGstin] = useState("");
    const [city, setCity] = useState("");
    const [address, setAddress] = useState("");
    const [upiId, setUpiId] = useState("");
    const [invoicePrefix, setInvoicePrefix] = useState("INV");
    const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);

    const loadBrands = useCallback(async () => {
        setLoading(true);
        setError(null);
        const res = await listBrands(expectedUserId);
        if (!res.ok) {
            setError(res.error ?? "Could not load brands.");
            setLoading(false);
            return;
        }
        if (res.userId && res.userId !== expectedUserId) {
            setError("Signed-in account changed. Close and reopen Brands.");
            setLoading(false);
            return;
        }
        setBrands(res.brands ?? []);
        setLoading(false);
    }, [expectedUserId]);

    useEffect(() => {
        if (!open) return;
        void loadBrands();
    }, [open, loadBrands]);

    const handleLogoSelect = (file: File | null) => {
        if (!file) return;
        if (!ALLOWED_LOGO_TYPES.has(file.type)) {
            setError("Upload a PNG, JPEG, or WebP logo (SVG is not allowed).");
            return;
        }
        if (file.size > 500 * 1024) {
            setError("Logo file must be 500 KB or smaller.");
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            const result = typeof reader.result === "string" ? reader.result : "";
            if (
                !result ||
                result.length > MAX_BRAND_LOGO_CHARS ||
                !isSafeRasterLogoDataUrl(result)
            ) {
                setError("Logo image format is invalid or too large.");
                return;
            }
            setError(null);
            setLogoDataUrl(result);
        };
        reader.readAsDataURL(file);
    };

    const handleCreate = async () => {
        if (!name.trim()) {
            setError("Enter a brand name.");
            return;
        }
        setSaving(true);
        setError(null);
        const res = await createBrand(
            {
                name: name.trim(),
                logoDataUrl,
                invoicePrefix: invoicePrefix.trim().toUpperCase() || "INV",
                sender: {
                    name: name.trim(),
                    gstin: gstin.trim().toUpperCase() || undefined,
                    city: city.trim() || undefined,
                    address: address.trim() || undefined,
                },
                paymentInformation: {
                    upiId: upiId.trim() || undefined,
                },
                defaultDocumentType: "tax_invoice",
            },
            expectedUserId
        );
        setSaving(false);
        if (!res.ok || !res.brand) {
            setError(res.error ?? "Could not create brand.");
            return;
        }
        setBrands((prev) =>
            res.brand!.isDefault
                ? [res.brand!, ...prev.map((b) => ({ ...b, isDefault: false }))]
                : [...prev, res.brand!]
        );
        setName("");
        setGstin("");
        setCity("");
        setAddress("");
        setUpiId("");
        setInvoicePrefix("INV");
        setLogoDataUrl(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        toast({
            title: "Brand profile saved",
            description: `${res.brand.name} is ready for invoicing.`,
        });
    };

    const handleSetDefault = async (brand: BrandProfile) => {
        setBusyId(brand.id);
        setError(null);
        const res = await updateBrand(brand.id, { isDefault: true }, expectedUserId);
        setBusyId(null);
        if (!res.ok) {
            setError(res.error ?? "Could not set default brand.");
            return;
        }
        setBrands((prev) =>
            prev.map((b) => ({ ...b, isDefault: b.id === brand.id }))
        );
    };

    const handleDelete = async (brand: BrandProfile) => {
        setBusyId(brand.id);
        setError(null);
        const res = await deleteBrand(brand.id, expectedUserId);
        setBusyId(null);
        if (!res.ok) {
            setError(res.error ?? "Could not delete brand.");
            return;
        }
        await loadBrands();
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[calc(100vw-1.5rem)] max-w-2xl max-h-[90vh] overflow-y-auto overflow-x-hidden p-4 sm:p-6">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-lg">
                        <Building2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>Multi-Brand Seller Profiles</span>
                    </DialogTitle>
                    <DialogDescription>
                        Manage distinct business identities, GSTINs, UPI details, and
                        raster logos across your agency brands.
                    </DialogDescription>
                </DialogHeader>

                {error && (
                    <div className="rounded-md border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                        {error}
                    </div>
                )}

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3 bg-slate-50/50 dark:bg-slate-900/30">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        Add New Brand
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                            <Label htmlFor="brand-name" className="text-xs">
                                Brand / Legal Name
                            </Label>
                            <Input
                                id="brand-name"
                                placeholder="e.g. PixelCraft Studio"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                            />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="brand-gstin" className="text-xs">
                                GSTIN (Optional)
                            </Label>
                            <Input
                                id="brand-gstin"
                                placeholder="27AABCP1234A1Z5"
                                maxLength={15}
                                value={gstin}
                                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                            />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="brand-prefix" className="text-xs">
                                Invoice Prefix
                            </Label>
                            <Input
                                id="brand-prefix"
                                placeholder="PCS"
                                maxLength={20}
                                value={invoicePrefix}
                                onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                            />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="brand-upi" className="text-xs">
                                UPI ID (Optional)
                            </Label>
                            <Input
                                id="brand-upi"
                                placeholder="studio@okhdfcbank"
                                value={upiId}
                                onChange={(e) => setUpiId(e.target.value)}
                            />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="brand-city" className="text-xs">
                                City (Optional)
                            </Label>
                            <Input
                                id="brand-city"
                                placeholder="Bengaluru"
                                value={city}
                                onChange={(e) => setCity(e.target.value)}
                            />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="brand-address" className="text-xs">
                                Address (Optional)
                            </Label>
                            <Input
                                id="brand-address"
                                placeholder="Indiranagar, 100 Feet Rd"
                                value={address}
                                onChange={(e) => setAddress(e.target.value)}
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <input
                                ref={fileInputRef}
                                id="brand-logo-upload"
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="hidden"
                                onChange={(e) =>
                                    handleLogoSelect(e.target.files?.[0] ?? null)
                                }
                            />
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => fileInputRef.current?.click()}
                            >
                                <Upload className="mr-1.5 h-3.5 w-3.5" />
                                {logoDataUrl ? "Change Logo" : "Upload Logo (PNG/JPG/WebP)"}
                            </Button>
                            {logoDataUrl && isSafeRasterLogoDataUrl(logoDataUrl) && (
                                <img
                                    src={logoDataUrl}
                                    alt="Selected brand logo preview"
                                    className="h-8 w-8 rounded border border-slate-200 object-contain bg-white"
                                />
                            )}
                        </div>
                        <Button
                            type="button"
                            size="sm"
                            disabled={saving}
                            onClick={handleCreate}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                            {saving ? (
                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <Plus className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            Save Brand
                        </Button>
                    </div>
                </div>

                <div className="space-y-2 pt-1">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Saved Brands ({brands.length})
                    </h3>
                    {loading ? (
                        <div className="flex items-center justify-center py-8 text-sm text-slate-500">
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            Loading brands...
                        </div>
                    ) : brands.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-4 py-6 text-center text-xs text-slate-500">
                            No brand profiles yet. Add your first brand above to switch
                            logos and GSTINs in one click.
                        </p>
                    ) : (
                        <div className="space-y-2">
                            {brands.map((brand) => (
                                <div
                                    key={brand.id}
                                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3"
                                >
                                    <div className="flex items-center gap-3 min-w-0">
                                        {brand.logoDataUrl &&
                                        isSafeRasterLogoDataUrl(brand.logoDataUrl) ? (
                                            <img
                                                src={brand.logoDataUrl}
                                                alt={`${brand.name} logo`}
                                                className="h-10 w-10 rounded-md border border-slate-200 object-contain bg-white shrink-0"
                                            />
                                        ) : (
                                            <div className="h-10 w-10 rounded-md bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                                                <Building2 className="h-5 w-5 text-slate-400" />
                                            </div>
                                        )}
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                                    {brand.name}
                                                </p>
                                                {brand.isDefault && (
                                                    <Badge
                                                        variant="outline"
                                                        className="text-[10px] border-emerald-200 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                                                    >
                                                        Default
                                                    </Badge>
                                                )}
                                            </div>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                Prefix: {brand.invoicePrefix}
                                                {brand.sender?.gstin
                                                    ? ` · GSTIN: ${brand.sender.gstin}`
                                                    : ""}
                                                {brand.paymentInformation?.upiId
                                                    ? ` · UPI: ${brand.paymentInformation.upiId}`
                                                    : ""}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {onApplyBrand && (
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                onClick={() => {
                                                    onApplyBrand(brand);
                                                    onOpenChange(false);
                                                }}
                                            >
                                                <Check className="mr-1 h-3.5 w-3.5 text-emerald-600" />
                                                Apply
                                            </Button>
                                        )}
                                        {!brand.isDefault && (
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                disabled={busyId === brand.id}
                                                onClick={() => handleSetDefault(brand)}
                                            >
                                                <Star className="mr-1 h-3.5 w-3.5" />
                                                Set Default
                                            </Button>
                                        )}
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="ghost"
                                            aria-label={`Delete ${brand.name}`}
                                            disabled={busyId === brand.id}
                                            onClick={() => handleDelete(brand)}
                                        >
                                            <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                                        </Button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
