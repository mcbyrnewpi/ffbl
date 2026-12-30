import type { NextAuthOptions } from 'next-auth';
import { PrismaAdapter } from '@next-auth/prisma-adapter';
import GoogleProvider from 'next-auth/providers/google';
import EmailProvider from 'next-auth/providers/email';
import CredentialsProvider from 'next-auth/providers/credentials';
import { prisma } from '@/lib/prisma';
import { emailFrom, sendEmail } from '@/server/email';
import MagicLinkEmail from '@/emails/MagicLinkEmail';

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  // The Dev Simulator (Credentials provider) requires JWT sessions.
  session: { strategy: 'jwt' },
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      allowDangerousEmailAccountLinking: true,
    }),
    EmailProvider({
      server: '', // Unused: sendVerificationRequest sends through Resend.
      from: emailFrom(), // E1: the default sender when EMAIL_FROM is unset
      sendVerificationRequest: async ({ identifier: email, url }) => {
        try {
          const host = new URL(url).host;
          const timeString = new Date().toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'America/New_York',
          });

          // Login links ignore the preview override: they must reach whoever asked to sign in.
          await sendEmail(
            'LOGIN',
            { to: [email], subject: `Log in to FFBL - ${timeString} ET`, react: MagicLinkEmail({ url, host }) },
            { useOverride: false, throwOnFailure: true },
          );
        } catch (error) {
          console.error('Failed to send magic link:', error);
          throw new Error('Failed to send verification email.');
        }
      },
    }),
  ],
  callbacks: {
    // Only users who already exist in the User table can sign in.
    async signIn({ user }) {
      if (!user.email) return false;
      const existingUser = await prisma.user.findUnique({
        where: { email: user.email.toLowerCase() },
        select: { id: true },
      });
      return Boolean(existingUser);
    },

    // The token stores only the user id. Role and team are never cached in it.
    async jwt({ token, user }) {
      if (user) token.id = user.id;
      return token;
    },

    // Re-read role, team and primary status on every session read, so removing a
    // co-manager or changing a role applies immediately (PLAN S6, S7).
    async session({ session, token }) {
      if (!token.id) return session;

      const dbUser = await prisma.user.findUnique({
        where: { id: token.id },
        select: { id: true, role: true, teamId: true, isPrimaryManager: true },
      });

      // A deleted user keeps a valid-looking token until it expires. Strip the
      // identity fields so every check treats them as signed out.
      if (!dbUser) {
        return { ...session, user: undefined } as unknown as typeof session;
      }

      session.user = {
        ...session.user,
        id: dbUser.id,
        role: dbUser.role,
        teamId: dbUser.teamId,
        isPrimaryManager: dbUser.isPrimaryManager,
      };
      return session;
    },
  },
};

// Dev Simulator: sign in as any existing user by email. Local `npm run dev` only.
if (process.env.NODE_ENV === 'development') {
  authOptions.providers.push(
    CredentialsProvider({
      id: 'dev-simulator',
      name: 'Dev Simulator',
      credentials: {
        email: { label: 'Simulate User by Email', type: 'email', placeholder: 'commish@ffbl.com' },
      },
      async authorize(credentials) {
        if (!credentials?.email) return null;
        return prisma.user.findUnique({ where: { email: credentials.email } });
      },
    })
  );
}
