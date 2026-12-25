import {
    Body,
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

type PaymentReminderEmailProps = {
    invoiceNumber: string;
    sellerName: string;
    clientName: string;
    amountDueText: string;
    dueDateText: string;
    statusLabel: string;
    messageText: string;
};

export default function PaymentReminderEmail({
    invoiceNumber,
    sellerName,
    clientName,
    amountDueText,
    dueDateText,
    statusLabel,
    messageText,
}: PaymentReminderEmailProps) {
    return (
        <Html>
            <Head />
            <Preview>
                Payment reminder for invoice #{invoiceNumber} ({amountDueText}) from {sellerName}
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
                                Payment Reminder: #{invoiceNumber}
                            </Heading>

                            <Text className="text-slate-700">
                                Hi {clientName},
                            </Text>

                            <Text className="text-slate-700">
                                {messageText}
                            </Text>

                            <Section className="bg-slate-50 border border-slate-200 rounded-md px-4 py-3 my-4">
                                <Text className="text-slate-600 text-sm m-0">
                                    <strong>Status:</strong> {statusLabel}
                                    <br />
                                    <strong>Amount Due:</strong> {amountDueText}
                                    <br />
                                    <strong>Due Date:</strong> {dueDateText}
                                    <br />
                                    <strong>From:</strong> {sellerName}
                                </Text>
                            </Section>

                            <Hr className="border-slate-200 my-5" />

                            <Text className="text-slate-500 text-xs m-0">
                                Sent via BillMint on behalf of {sellerName}. If you have already paid this invoice, please disregard this reminder.
                            </Text>
                        </Section>
                    </Container>
                </Body>
            </Tailwind>
        </Html>
    );
}
