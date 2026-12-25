"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
    CheckCircle2,
    Clock,
    LifeBuoy,
    Loader2,
    Send,
    Zap,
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
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import {
    AGENCY_SLA_HOURS,
    createSupportTicket,
    formatSupportCategoryLabel,
    formatSupportStatusLabel,
    listSupportTickets,
    updateSupportTicketStatus,
    type SupportTicket,
    type SupportTicketCategory,
    type SupportTicketPriority,
} from "@/lib/support";

type SupportModalProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    expectedUserId: string;
};

function formatSlaTimestamp(iso: string): string {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return "4h SLA";
    return parsed.toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
    });
}

export default function SupportModal({
    open,
    onOpenChange,
    expectedUserId,
}: SupportModalProps) {
    const { toast } = useToast();
    const expectedUserIdRef = useRef(expectedUserId);
    expectedUserIdRef.current = expectedUserId;

    const [tickets, setTickets] = useState<SupportTicket[]>([]);
    const [loading, setLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [updatingId, setUpdatingId] = useState<string | null>(null);
    const [priorityDeliveryActive, setPriorityDeliveryActive] = useState(true);
    const [slaHours, setSlaHours] = useState(AGENCY_SLA_HOURS);
    const [error, setError] = useState<string | null>(null);

    const [subject, setSubject] = useState("");
    const [category, setCategory] = useState<SupportTicketCategory>("reminders");
    const [priority, setPriority] = useState<SupportTicketPriority>("high");
    const [message, setMessage] = useState("");

    const loadTickets = useCallback(async () => {
        const capturedUserId = expectedUserId;
        setLoading(true);
        setError(null);
        const res = await listSupportTickets(capturedUserId);
        if (expectedUserIdRef.current !== capturedUserId) return;
        if (res.userId && res.userId !== expectedUserIdRef.current) {
            setError("Signed-in account changed. Close and reopen Support.");
            setLoading(false);
            return;
        }
        if (!res.ok) {
            setError(res.error ?? "Could not load support tickets.");
        } else {
            setTickets(res.tickets ?? []);
            setPriorityDeliveryActive(Boolean(res.priorityDeliveryActive));
            setSlaHours(res.slaHours ?? AGENCY_SLA_HOURS);
        }
        setLoading(false);
    }, [expectedUserId]);

    useEffect(() => {
        if (!open) return;
        void loadTickets();
    }, [open, loadTickets]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (subject.trim().length < 3) {
            setError("Enter a concise subject (at least 3 characters).");
            return;
        }
        if (message.trim().length < 10) {
            setError("Describe your request in at least 10 characters.");
            return;
        }
        setSubmitting(true);
        setError(null);
        const res = await createSupportTicket(
            {
                subject: subject.trim(),
                category,
                priority,
                message: message.trim(),
            },
            expectedUserId
        );
        setSubmitting(false);
        if (!res.ok || !res.ticket) {
            setError(res.error ?? "Could not submit ticket.");
            return;
        }
        setTickets((prev) => [res.ticket as SupportTicket, ...prev]);
        setSubject("");
        setMessage("");
        setPriority("high");
        toast({
            title: "Priority Ticket Submitted",
            description: `Target response: ${priority === "urgent" ? "1 hour" : `${slaHours} hours`}.`,
        });
    };

    const handleToggleStatus = async (ticket: SupportTicket) => {
        const nextStatus = ticket.status === "resolved" ? "open" : "resolved";
        setUpdatingId(ticket.id);
        setError(null);
        const res = await updateSupportTicketStatus(
            ticket.id,
            nextStatus,
            expectedUserId
        );
        setUpdatingId(null);
        if (!res.ok || !res.ticket) {
            setError(res.error ?? "Could not update ticket status.");
            return;
        }
        setTickets((prev) =>
            prev.map((item) => (item.id === ticket.id ? (res.ticket as SupportTicket) : item))
        );
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto overflow-x-hidden">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-lg">
                        <LifeBuoy className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                        Priority Delivery & Support
                        <Badge variant="secondary" className="text-[10px]">
                            Agency
                        </Badge>
                    </DialogTitle>
                    <DialogDescription>
                        Agency reminders jump ahead of standard retry queues, backed by
                        dedicated {slaHours}-hour SLA support.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-50/60 p-3 dark:bg-emerald-950/20">
                        <div className="flex min-w-0 items-start gap-2.5">
                            <Zap className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            <div className="min-w-0">
                                <p className="text-sm font-medium text-foreground">
                                    Priority Reminder Delivery{" "}
                                    {priorityDeliveryActive ? "Active" : "Standard"}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    Outbound reminder retries are prioritized ahead of Pro queues
                                    in the daily cron dispatcher.
                                </p>
                            </div>
                        </div>
                        <Badge variant="outline" className="shrink-0 gap-1">
                            <Clock className="h-3 w-3" />
                            {slaHours}h SLA
                        </Badge>
                    </div>

                    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 rounded-lg border border-border p-3">
                        <p className="text-sm font-medium text-foreground">
                            Open Priority Ticket
                        </p>
                        <div className="space-y-1.5">
                            <Label htmlFor="support-subject">Subject</Label>
                            <Input
                                id="support-subject"
                                placeholder="e.g. Custom SMTP / reminder delay for client brand"
                                value={subject}
                                onChange={(e) => setSubject(e.target.value)}
                                maxLength={160}
                                disabled={submitting}
                            />
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label htmlFor="support-category">Category</Label>
                                <Select
                                    value={category}
                                    onValueChange={(v) =>
                                        setCategory(v as SupportTicketCategory)
                                    }
                                    disabled={submitting}
                                >
                                    <SelectTrigger id="support-category">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="reminders">Priority Reminders</SelectItem>
                                        <SelectItem value="gst_compliance">GST & CA Exports</SelectItem>
                                        <SelectItem value="brands_team">Brands & Team Seats</SelectItem>
                                        <SelectItem value="billing">Billing & Plans</SelectItem>
                                        <SelectItem value="technical">Technical Issue</SelectItem>
                                        <SelectItem value="other">Other</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="support-priority">Urgency</Label>
                                <Select
                                    value={priority}
                                    onValueChange={(v) =>
                                        setPriority(v as SupportTicketPriority)
                                    }
                                    disabled={submitting}
                                >
                                    <SelectTrigger id="support-priority">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="high">High ({slaHours}h SLA)</SelectItem>
                                        <SelectItem value="urgent">Urgent (1h SLA)</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="support-message">Details</Label>
                            <Textarea
                                id="support-message"
                                placeholder="Share invoice number, brand name, or steps to reproduce..."
                                rows={3}
                                maxLength={3000}
                                value={message}
                                onChange={(e) => setMessage(e.target.value)}
                                disabled={submitting}
                            />
                        </div>
                        <div className="flex justify-end">
                            <Button
                                type="submit"
                                variant="brand"
                                size="sm"
                                disabled={submitting}
                                className="w-full sm:w-auto"
                            >
                                {submitting ? (
                                    <>
                                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                                        Submitting...
                                    </>
                                ) : (
                                    <>
                                        <Send className="mr-1.5 h-4 w-4" />
                                        Submit Ticket
                                    </>
                                )}
                            </Button>
                        </div>
                    </form>

                    {error && (
                        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                            {error}
                        </div>
                    )}

                    <div className="space-y-2">
                        <p className="text-sm font-medium text-foreground">
                            Your Priority Tickets ({tickets.length})
                        </p>
                        {loading ? (
                            <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                Loading tickets...
                            </div>
                        ) : tickets.length === 0 ? (
                            <p className="rounded-lg border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
                                No support tickets yet. Priority responses arrive within {slaHours} hours.
                            </p>
                        ) : (
                            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                                {tickets.map((ticket) => (
                                    <div
                                        key={ticket.id}
                                        className="space-y-2 rounded-lg border border-border p-3"
                                    >
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <p className="truncate text-sm font-medium text-foreground">
                                                    {ticket.subject}
                                                </p>
                                                <p className="text-[11px] text-muted-foreground">
                                                    {formatSupportCategoryLabel(ticket.category)} · SLA:{" "}
                                                    {formatSlaTimestamp(ticket.slaTargetAt)}
                                                </p>
                                            </div>
                                            <div className="flex shrink-0 items-center gap-1.5">
                                                <Badge
                                                    variant={
                                                        ticket.priority === "urgent"
                                                            ? "destructive"
                                                            : "secondary"
                                                    }
                                                    className="text-[10px] uppercase"
                                                >
                                                    {ticket.priority}
                                                </Badge>
                                                <Badge variant="outline" className="text-[10px]">
                                                    {formatSupportStatusLabel(ticket.status)}
                                                </Badge>
                                            </div>
                                        </div>
                                        <p className="break-words text-xs text-muted-foreground">
                                            {ticket.message}
                                        </p>
                                        <div className="flex justify-end">
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                className="h-7 px-2.5 text-xs"
                                                disabled={updatingId === ticket.id}
                                                onClick={() => void handleToggleStatus(ticket)}
                                            >
                                                {updatingId === ticket.id ? (
                                                    <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                                                ) : (
                                                    <CheckCircle2 className="mr-1 h-3 w-3" />
                                                )}
                                                {ticket.status === "resolved"
                                                    ? "Reopen"
                                                    : "Mark Resolved"}
                                            </Button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
