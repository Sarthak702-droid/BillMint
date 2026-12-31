import {
    Body,
    Button,
    Container,
    Head,
    Heading,
    Hr,
    Html,
    Preview,
    Section,
    Tailwind,
    Text,
} from "@react-email/components";

type TeamInviteEmailProps = {
    inviterEmail: string;
    roleLabel: string;
    displayName?: string;
    inviteToken: string;
    acceptUrl: string;
    expiresAtLabel: string;
};

export default function TeamInviteEmail({
    inviterEmail,
    roleLabel,
    displayName,
    inviteToken,
    acceptUrl,
    expiresAtLabel,
}: TeamInviteEmailProps) {
    const greeting = displayName?.trim() ? `Hi ${displayName.trim()},` : "Hi there,";
    return (
        <Html>
            <Head />
            <Preview>
                You&apos;ve been invited to join a BillMint Agency workspace as {roleLabel}
            </Preview>
            <Tailwind>
                <Body className="bg-slate-50 font-sans">
                    <Container>
                        <Section className="bg-white border border-slate-200 my-10 px-10 py-6 rounded-lg">
                            <Text className="text-2xl font-extrabold tracking-tight m-0 mb-4">
                                <span style={{ color: "#0F172A" }}>Bill</span>
                                <span style={{ color: "#10B981" }}>Mint</span>
                            </Text>

                            <Heading className="leading-tight text-slate-900 text-xl">
                                Workspace Team Invitation
                            </Heading>

                            <Text className="text-slate-700">{greeting}</Text>

                            <Text className="text-slate-700">
                                <strong>{inviterEmail}</strong> has invited you to collaborate in
                                their BillMint Agency workspace with the{" "}
                                <strong>{roleLabel}</strong> role.
                            </Text>

                            <Section className="my-5">
                                <Button
                                    href={acceptUrl}
                                    className="bg-emerald-600 text-white font-semibold px-5 py-3 rounded-md text-sm"
                                >
                                    Open BillMint &amp; Accept Invite
                                </Button>
                            </Section>

                            <Section className="bg-slate-50 border border-slate-200 rounded-md px-4 py-3 my-4">
                                <Text className="text-slate-600 text-xs m-0">
                                    <strong>Invite Token (paste inside Team &amp; Roles):</strong>
                                    <br />
                                    <span style={{ fontFamily: "monospace", wordBreak: "break-all" }}>
                                        {inviteToken}
                                    </span>
                                    <br />
                                    <br />
                                    <strong>Expires:</strong> {expiresAtLabel}
                                </Text>
                            </Section>

                            <Hr className="border-slate-200 my-5" />

                            <Text className="text-slate-500 text-xs m-0">
                                Sign in with this exact Google account email to accept the
                                invitation. If you were not expecting this invite, you can safely
                                ignore this email.
                            </Text>
                        </Section>
                    </Container>
                </Body>
            </Tailwind>
        </Html>
    );
}
