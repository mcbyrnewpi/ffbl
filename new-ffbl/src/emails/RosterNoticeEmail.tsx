// Sent, if the commissioner chooses, to every manager of a team whose roster needs fixing: over the
// offseason cap, or over a limit once limits are turned on (server/season/notices.ts).
import { Html, Head, Preview, Body, Container, Section, Text, Button } from '@react-email/components';
import * as React from 'react';

type Props = { heading: string; problem: string; action: string; teamId: string; appUrl: string };

export const RosterNoticeEmail = ({ heading, problem, action, teamId, appUrl }: Props) => (
  <Html>
    <Head />
    <Preview>{problem}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Section style={header}>
          <Text style={headerText}>{heading}</Text>
        </Section>
        <Section style={content}>
          <Section style={problemBox}>
            <Text style={problemText}>{problem}</Text>
          </Section>
          <Text style={paragraph}>{action}</Text>
          <Section style={btnContainer}>
            <Button href={`${appUrl}/teams/${teamId}`} style={button}>
              Open your roster
            </Button>
          </Section>
          <Text style={footer}>You are receiving this email because you are a manager in the Franklin Fantasy Baseball League.</Text>
        </Section>
      </Container>
    </Body>
  </Html>
);

// Same styles as the trade emails.
const main = { backgroundColor: '#f8fafc', fontFamily: 'system-ui, -apple-system, sans-serif' };
const container = { margin: '0 auto', padding: '20px 0 48px', width: '580px', maxWidth: '100%' };
const header = { backgroundColor: '#1e3a8a', padding: '32px 24px', borderRadius: '8px 8px 0 0', textAlign: 'center' as const };
const headerText = { color: '#ffffff', fontSize: '28px', fontWeight: '800', margin: '0', letterSpacing: '-0.5px' };
const content = { backgroundColor: '#ffffff', padding: '32px', borderRadius: '0 0 8px 8px', border: '1px solid #e2e8f0' };
const paragraph = { fontSize: '16px', lineHeight: '24px', color: '#334155', margin: '0 0 20px 0' };
const problemBox = { backgroundColor: '#fffbeb', padding: '16px 20px', borderRadius: '8px', border: '1px solid #fcd34d', marginBottom: '20px' };
const problemText = { fontSize: '15px', lineHeight: '22px', color: '#78350f', margin: '0' };
const btnContainer = { textAlign: 'center' as const, marginTop: '10px', marginBottom: '32px' };
const button = {
  backgroundColor: '#2563eb',
  borderRadius: '6px',
  color: '#fff',
  fontSize: '16px',
  fontWeight: 'bold',
  textDecoration: 'none',
  textAlign: 'center' as const,
  display: 'inline-block',
  padding: '14px 32px',
};
const footer = { fontSize: '12px', color: '#94a3b8', textAlign: 'center' as const, marginTop: '48px' };

export default RosterNoticeEmail;
