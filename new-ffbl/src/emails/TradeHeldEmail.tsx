// src/emails/TradeHeldEmail.tsx
// Sent to a team whose moves or roster are holding up a trade every team has approved.
import { Html, Head, Preview, Body, Container, Section, Text, Button } from '@react-email/components';
import * as React from 'react';
import type { HeldTradeNotice } from '@/server/trades/held-notice';

type Props = HeldTradeNotice & { tradeId: string; appUrl: string };

export const TradeHeldEmail = ({ intro, problem, cutoff, tradeId, appUrl }: Props) => (
  <Html>
    <Head />
    <Preview>{intro}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Section style={header}>
          <Text style={headerText}>Trade on hold</Text>
        </Section>
        <Section style={content}>
          <Text style={paragraph}>{intro}</Text>
          <Section style={problemBox}>
            <Text style={problemText}>{problem}</Text>
          </Section>
          <Text style={paragraph}>
            <strong>{cutoff}</strong>
          </Text>
          <Section style={btnContainer}>
            <Button href={`${appUrl}/trades/${tradeId}`} style={button}>
              Update your moves
            </Button>
          </Section>
          <Text style={footer}>You are receiving this email because you are a manager in the Franklin Fantasy Baseball League.</Text>
        </Section>
      </Container>
    </Body>
  </Html>
);

// Same styles as the other trade emails.
const main = { backgroundColor: '#f8fafc', fontFamily: 'system-ui, -apple-system, sans-serif' };
const container = { margin: '0 auto', padding: '20px 0 48px', width: '580px', maxWidth: '100%' };
const header = { backgroundColor: '#1e3a8a', padding: '32px 24px', borderRadius: '8px 8px 0 0', textAlign: 'center' as const };
const headerText = { color: '#ffffff', fontSize: '28px', fontWeight: '800', margin: '0', letterSpacing: '-0.5px' };
const content = { backgroundColor: '#ffffff', padding: '32px', borderRadius: '0 0 8px 8px', border: '1px solid #e2e8f0' };
const paragraph = { fontSize: '16px', lineHeight: '24px', color: '#334155', margin: '0 0 20px 0' };
const problemBox = { backgroundColor: '#fffbeb', padding: '16px 20px', borderRadius: '8px', border: '1px solid #fcd34d', marginBottom: '20px' };
const problemText = { fontSize: '15px', lineHeight: '22px', color: '#78350f', margin: '0' };
const btnContainer = { textAlign: 'center' as const, marginTop: '10px', marginBottom: '32px' };
const button = { backgroundColor: '#2563eb', borderRadius: '6px', color: '#fff', fontSize: '16px', fontWeight: 'bold', textDecoration: 'none', textAlign: 'center' as const, display: 'inline-block', padding: '14px 32px' };
const footer = { fontSize: '12px', color: '#94a3b8', textAlign: 'center' as const, marginTop: '48px' };

export default TradeHeldEmail;
