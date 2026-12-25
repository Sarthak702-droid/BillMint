"use client";

import { useState } from "react";
import { Loader2, ShieldCheck, UserPlus } from "lucide-react";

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
import { acceptTeamInvite, formatTeamRoleLabel } from "@/lib/team";

type AcceptTeamInviteModalProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    expectedUserId: string;
};

export default function AcceptTeamInviteModal({
    open,
    onOpenChange,
    expectedUserId,
}: AcceptTeamInviteModalProps) {
    const { toast } = useToast();
    const [token, setToken] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleAccept = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!token.trim()) {
            setError("Paste the invite token shared by the workspace owner.");
            return;
        }
        setSubmitting(true);
        setError(null);
        const res = await acceptTeamInvite(token.trim(), expectedUserId);
        setSubmitting(false);
        if (!res.ok || !res.member) {
            setError(res.error ?? "Could not accept team invite.");
            return;
        }
        setToken("");
        toast({
            title: "Joined workspace",
            description: `Invite accepted with ${formatTeamRoleLabel(res.member.role)} access.`,
        });
        onOpenChange(false);
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[calc(100vw-2rem)] max-w-md">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <UserPlus className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        Join Agency Workspace
                    </DialogTitle>
                    <DialogDescription>
                        Paste a team invite token to join an Agency workspace with your
                        signed-in Google account. No paid plan required.
                    </DialogDescription>
                </DialogHeader>
                <form onSubmit={(e) => void handleAccept(e)} className="space-y-3">
                    <div className="space-y-1.5">
                        <Label htmlFor="join-team-token">Invite Token</Label>
                        <Input
                            id="join-team-token"
                            placeholder="Paste invite token"
                            value={token}
                            onChange={(e) => setToken(e.target.value)}
                            disabled={submitting}
                        />
                    </div>
                    {error && (
                        <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                            {error}
                        </p>
                    )}
                    <div className="flex justify-end gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={submitting}
                            onClick={() => onOpenChange(false)}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="brand"
                            size="sm"
                            disabled={submitting || !token.trim()}
                        >
                            {submitting ? (
                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            Accept Invite
                        </Button>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
}
