import { Body, Button, Container, Head, Heading, Hr, Html, Img, Preview, Section, Text } from "@react-email/components";
import type { ReactNode } from "react";
import type { Contractor } from "../contractors";
import { formatCents } from "../money";

type Brand = Pick<Contractor, "business_name" | "logo_url" | "brand_color" | "accent_color">;

function Layout({ brand, preview, children }: { brand: Brand; preview: string; children: ReactNode }) {
  return (
    <Html lang="en">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: "#f6f5f0", fontFamily: "Helvetica, Arial, sans-serif", margin: 0, padding: "24px 0" }}>
        <Container style={{ backgroundColor: "#ffffff", maxWidth: 520, borderRadius: 8, overflow: "hidden", border: "1px solid #dcdad0" }}>
          <Section style={{ backgroundColor: brand.brand_color, padding: "20px 24px" }}>
            {brand.logo_url ? (
              <Img src={brand.logo_url} alt={brand.business_name} height={40} />
            ) : (
              <Text style={{ color: brand.accent_color, fontSize: 20, fontWeight: 700, margin: 0 }}>{brand.business_name}</Text>
            )}
          </Section>
          <Section style={{ padding: "8px 24px 24px" }}>{children}</Section>
        </Container>
      </Body>
    </Html>
  );
}

function PayButton({ brand, href, label }: { brand: Brand; href: string; label: string }) {
  return (
    <Button
      href={href}
      style={{ backgroundColor: brand.accent_color, color: "#15140f", fontWeight: 700, padding: "12px 22px", borderRadius: 6, fontSize: 16 }}
    >
      {label}
    </Button>
  );
}

const muted = { color: "#5f5c52", fontSize: 14 };

export type InvoiceEmailProps = {
  brand: Brand;
  customerName: string;
  number: number;
  amountDueCents: number;
  dueDate: string;
  link: string;
  note: string | null;
};

export function InvoiceEmail(p: InvoiceEmailProps) {
  return (
    <Layout brand={p.brand} preview={`Invoice ${p.number} for ${formatCents(p.amountDueCents)}`}>
      <Heading as="h2" style={{ fontSize: 20 }}>Invoice {p.number}</Heading>
      <Text>Hi {p.customerName},</Text>
      <Text>
        {p.brand.business_name} sent you an invoice for <strong>{formatCents(p.amountDueCents)}</strong>, due{" "}
        <strong>{formatDate(p.dueDate)}</strong>.
      </Text>
      {p.note ? <Text style={{ whiteSpace: "pre-line" }}>{p.note}</Text> : null}
      <Section style={{ margin: "20px 0" }}>
        <PayButton brand={p.brand} href={p.link} label="View and pay" />
      </Section>
      <Text style={muted}>Paying by bank transfer is free for you and keeps fees low for {p.brand.business_name}.</Text>
      <Hr />
      <Text style={muted}>Questions? Just reply to this email.</Text>
    </Layout>
  );
}

export function ReminderEmail(p: InvoiceEmailProps & { overdue: boolean }) {
  return (
    <Layout brand={p.brand} preview={`Reminder: invoice ${p.number} for ${formatCents(p.amountDueCents)}`}>
      <Heading as="h2" style={{ fontSize: 20 }}>
        {p.overdue ? `Invoice ${p.number} is past due` : `Invoice ${p.number} is due ${formatDate(p.dueDate)}`}
      </Heading>
      <Text>Hi {p.customerName},</Text>
      <Text>
        This is a friendly reminder that <strong>{formatCents(p.amountDueCents)}</strong> is{" "}
        {p.overdue ? `past due since ${formatDate(p.dueDate)}` : `due ${formatDate(p.dueDate)}`}.
      </Text>
      <Section style={{ margin: "20px 0" }}>
        <PayButton brand={p.brand} href={p.link} label="View and pay" />
      </Section>
      <Text style={muted}>If you've already paid, thank you, and please ignore this email.</Text>
    </Layout>
  );
}

export function ReceiptEmail(p: { brand: Brand; customerName: string; number: number; paidCents: number; link: string }) {
  return (
    <Layout brand={p.brand} preview={`Receipt for invoice ${p.number}`}>
      <Heading as="h2" style={{ fontSize: 20 }}>Thank you for your payment</Heading>
      <Text>Hi {p.customerName},</Text>
      <Text>
        {p.brand.business_name} received your payment of <strong>{formatCents(p.paidCents)}</strong> for invoice {p.number}. The
        paid invoice is attached as a PDF.
      </Text>
      <Text style={muted}>
        You can view it any time at <a href={p.link}>{p.link}</a>.
      </Text>
    </Layout>
  );
}

export function OwnerNoticeEmail(p: { brand: Brand; heading: string; lines: string[]; link: string; linkLabel: string }) {
  return (
    <Layout brand={p.brand} preview={p.heading}>
      <Heading as="h2" style={{ fontSize: 20 }}>{p.heading}</Heading>
      {p.lines.map((l, i) => (
        <Text key={i}>{l}</Text>
      ))}
      <Section style={{ margin: "20px 0" }}>
        <PayButton brand={p.brand} href={p.link} label={p.linkLabel} />
      </Section>
    </Layout>
  );
}

export function SignInEmail(p: { brand: Brand; link: string }) {
  return (
    <Layout brand={p.brand} preview="Your sign-in link">
      <Heading as="h2" style={{ fontSize: 20 }}>Sign in to your invoices</Heading>
      <Text>Use the button below to sign in. The link works once and expires in 15 minutes.</Text>
      <Section style={{ margin: "20px 0" }}>
        <PayButton brand={p.brand} href={p.link} label="Sign in" />
      </Section>
      <Text style={muted}>If you didn't ask to sign in, you can ignore this email.</Text>
    </Layout>
  );
}

export function formatDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}
