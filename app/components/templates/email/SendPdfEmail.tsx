// React-email
import {
    Html,
    Body,
    Head,
    Heading,
    Hr,
    Container,
    Preview,
    Section,
    Text,
} from "@react-email/components";
import { Tailwind } from "@react-email/tailwind";

type SendPdfEmailProps = {
    invoiceNumber: string;
};

export default function SendPdfEmail({ invoiceNumber }: SendPdfEmailProps) {
    return (
        <Html>
            <Head />
            <Preview>
                Your BillMint invoice #{invoiceNumber} is ready for download
            </Preview>
            <Tailwind>
                <Body className="bg-slate-50 font-sans">
                    <Container>
                        <Section className="bg-white border border-slate-200 my-10 px-10 py-6 rounded-lg">
                            <Text className="text-2xl font-extrabold tracking-tight m-0 mb-4">
                                <span style={{ color: "#0F172A" }}>Bill</span>
                                <span style={{ color: "#10B981" }}>Mint</span>
                            </Text>

                            <Heading className="leading-tight text-slate-900">
                                Thanks for using BillMint!
                            </Heading>

                            <Text className="text-slate-700">
                                We&apos;re pleased to inform you that your
                                invoice{" "}
                                <b>#{invoiceNumber}</b> is ready. Please find
                                the attached PDF document.
                            </Text>

                            <Hr className="border-slate-200 my-5" />

                            <Text className="text-slate-600 text-sm">
                                Best Regards,
                                <br />
                                BillMint Team
                            </Text>
                        </Section>
                    </Container>
                </Body>
            </Tailwind>
        </Html>
    );
}
