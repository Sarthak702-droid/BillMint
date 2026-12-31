"use client";

import { useCallback, useEffect, useState } from "react";
import {
    Copy,
    Loader2,
    ShieldCheck,
    Trash2,
    UserPlus,
    Users,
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
import { useToast } from "@/components/ui/use-toast";
import {
    acceptTeamInvite,
    formatTeamRoleLabel,
    inviteTeamMember,
    listTeamMembers,
    MAX_TEAM_SEATS,
    removeTeamMember,
    updateTeamMemberRole,
    type AssignableTeamRole,
    type TeamMember,
} from "@/lib/team";

type TeamModalProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    expectedUserId: string;
};

export default function TeamModal({
    open,
    onOpenChange,
    expectedUserId,
}: TeamModalProps) {
    const { toast } = useToast();
    const [loading, setLoading] = useState(false);
    const [inviting, setInviting] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [members, setMembers] = useState<TeamMember[]>([]);
    const [maxSeats, setMaxSeats] = useState(MAX_TEAM_SEATS);

    const [email, setEmail] = useState("");
    const [displayName, setDisplayName] = useState("");
    const [role, setRole] = useState<AssignableTeamRole>("editor");
    const [lastInviteToken, setLastInviteToken] = useState<string | null>(null);
    const [acceptToken, setAcceptToken] = useState("");
    const [accepting, setAccepting] = useState(false);

    const loadTeam = useCallback(async () => {
        setLoading(true);
        setError(null);
        const res = await listTeamMembers(expectedUserId);
        if (!res.ok) {
            setError(res.error ?? "Could not load team members.");
            setLoading(false);
            return;
        }
        if (res.userId && res.userId !== expectedUserId) {
            setError("Signed-in account changed. Close and reopen Team.");
            setLoading(false);
            return;
        }
        setMembers(res.members ?? []);
        if (res.maxSeats) setMaxSeats(res.maxSeats);
        setLoading(false);
    }, [expectedUserId]);

    useEffect(() => {
        if (!open) return;
        void loadTeam();
    }, [open, loadTeam]);

    const handleInvite = async () => {
        if (!email.trim()) {
            setError("Enter a teammate email address.");
            return;
        }
        setInviting(true);
        setError(null);
        const res = await inviteTeamMember(
            {
                email: email.trim(),
                displayName: displayName.trim(),
                role,
            },
            expectedUserId
        );
        setInviting(false);
        if (!res.ok || !res.member) {
            setError(res.error ?? "Could not send invite.");
            return;
        }
        setMembers((prev) => [...prev, res.member!]);
        setEmail("");
        setDisplayName("");
        setLastInviteToken(res.inviteToken ?? null);
        toast({
            title: res.emailSent ? "Team invite emailed" : "Team invite created",
            description: res.emailSent
                ? `Sent invite email to ${res.member.memberEmail} as ${formatTeamRoleLabel(res.member.role)}.`
                : `Invited ${res.member.memberEmail} as ${formatTeamRoleLabel(res.member.role)}. Share the invite token below.`,
        });
    };

    const handleRoleChange = async (
        member: TeamMember,
        nextRole: AssignableTeamRole
    ) => {
        setBusyId(member.id);
        setError(null);
        const res = await updateTeamMemberRole(member.id, nextRole, expectedUserId);
        setBusyId(null);
        if (!res.ok || !res.member) {
            setError(res.error ?? "Could not update role.");
            return;
        }
        setMembers((prev) =>
            prev.map((m) => (m.id === member.id ? res.member! : m))
        );
    };

    const handleRemove = async (member: TeamMember) => {
        setBusyId(member.id);
        setError(null);
        const res = await removeTeamMember(member.id, expectedUserId);
        setBusyId(null);
        if (!res.ok) {
            setError(res.error ?? "Could not remove member.");
            return;
        }
        setMembers((prev) => prev.filter((m) => m.id !== member.id));
    };

    const handleAcceptInvite = async () => {
        if (!acceptToken.trim()) {
            setError("Paste an invite token to join a workspace.");
            return;
        }
        setAccepting(true);
        setError(null);
        const res = await acceptTeamInvite(acceptToken.trim(), expectedUserId);
        setAccepting(false);
        if (!res.ok || !res.member) {
            setError(res.error ?? "Could not accept invite token.");
            return;
        }
        setAcceptToken("");
        toast({
            title: "Invite accepted",
            description: `Joined workspace as ${formatTeamRoleLabel(res.member.role)}.`,
        });
        void loadTeam();
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[calc(100vw-1.5rem)] max-w-2xl max-h-[90vh] overflow-y-auto overflow-x-hidden p-4 sm:p-6">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-lg">
                        <Users className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>Team Seats &amp; Role Permissions</span>
                    </DialogTitle>
                    <DialogDescription>
                        Invite teammates or your CA with scoped access ({members.length} /{" "}
                        {maxSeats} seats used).
                    </DialogDescription>
                </DialogHeader>

                {error && (
                    <div className="rounded-md border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                        {error}
                    </div>
                )}

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/50 dark:bg-slate-900/30 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                        <ShieldCheck className="h-4 w-4 text-emerald-600" />
                        <span>Role Permissions</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                        <div className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-2">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                                Admin
                            </p>
                            <p>Brands, team, reminders, create &amp; delete invoices</p>
                        </div>
                        <div className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-2">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                                Editor
                            </p>
                            <p>Create invoices, reminders, and export CA packs</p>
                        </div>
                        <div className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-2">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                                Viewer (CA)
                            </p>
                            <p>Read-only invoices &amp; monthly CA ZIP exports</p>
                        </div>
                    </div>
                </div>

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 sm:p-4 space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        Invite Team Member
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="space-y-1">
                            <Label htmlFor="team-email" className="text-xs">
                                Email Address
                            </Label>
                            <Input
                                id="team-email"
                                type="email"
                                placeholder="ca@firm.in"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                            />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="team-name" className="text-xs">
                                Name (Optional)
                            </Label>
                            <Input
                                id="team-name"
                                placeholder="Ananya Verma"
                                value={displayName}
                                onChange={(e) => setDisplayName(e.target.value)}
                            />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="team-role" className="text-xs">
                                Role
                            </Label>
                            <Select
                                value={role}
                                onValueChange={(v) => setRole(v as AssignableTeamRole)}
                            >
                                <SelectTrigger id="team-role">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="admin">Admin</SelectItem>
                                    <SelectItem value="editor">Editor</SelectItem>
                                    <SelectItem value="viewer">Viewer (CA)</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <div className="flex justify-end">
                        <Button
                            type="button"
                            size="sm"
                            disabled={inviting}
                            onClick={handleInvite}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                            {inviting ? (
                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <UserPlus className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            Invite Member
                        </Button>
                    </div>
                    {lastInviteToken && (
                        <div className="rounded-md border border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-emerald-900 dark:text-emerald-200 break-all">
                                One-time invite code:{" "}
                                <strong className="font-mono">{lastInviteToken}</strong>
                            </span>
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                    void navigator.clipboard?.writeText(lastInviteToken);
                                    toast({ title: "Invite code copied" });
                                }}
                            >
                                <Copy className="mr-1 h-3 w-3" />
                                Copy
                            </Button>
                        </div>
                    )}
                </div>

                <div className="space-y-2 pt-1">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Active &amp; Invited Seats ({members.length})
                    </h3>
                    {loading ? (
                        <div className="flex items-center justify-center py-8 text-sm text-slate-500">
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            Loading team...
                        </div>
                    ) : members.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-4 py-6 text-center text-xs text-slate-500">
                            No team members invited yet. Add your first teammate or CA above.
                        </p>
                    ) : (
                        <div className="space-y-2">
                            {members.map((member) => (
                                <div
                                    key={member.id}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 p-3"
                                >
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                                {member.displayName || member.memberEmail}
                                            </p>
                                            <Badge variant="outline" className="text-[10px]">
                                                {member.status === "active" ? "Active" : "Invited"}
                                            </Badge>
                                        </div>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                            {member.memberEmail}
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        <Select
                                            value={
                                                member.role === "owner" ? "admin" : member.role
                                            }
                                            disabled={
                                                busyId === member.id || member.role === "owner"
                                            }
                                            onValueChange={(v) =>
                                                handleRoleChange(
                                                    member,
                                                    v as AssignableTeamRole
                                                )
                                            }
                                        >
                                            <SelectTrigger
                                                className="h-8 w-[140px] text-xs"
                                                aria-label={`Role for ${member.memberEmail}`}
                                            >
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="admin">Admin</SelectItem>
                                                <SelectItem value="editor">Editor</SelectItem>
                                                <SelectItem value="viewer">Viewer (CA)</SelectItem>
                                            </SelectContent>
                                        </Select>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="ghost"
                                            aria-label={`Remove ${member.memberEmail}`}
                                            disabled={
                                                busyId === member.id || member.role === "owner"
                                            }
                                            onClick={() => handleRemove(member)}
                                        >
                                            <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                                        </Button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="mt-4 space-y-2 rounded-lg border border-border p-3">
                    <Label htmlFor="team-accept-token" className="text-xs font-medium">
                        Have an invite token? Accept workspace invite
                    </Label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                        <Input
                            id="team-accept-token"
                            placeholder="Paste invite token"
                            value={acceptToken}
                            onChange={(e) => setAcceptToken(e.target.value)}
                            disabled={accepting}
                        />
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={accepting || !acceptToken.trim()}
                            onClick={() => void handleAcceptInvite()}
                            className="shrink-0"
                        >
                            {accepting ? (
                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            Accept Invite
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
