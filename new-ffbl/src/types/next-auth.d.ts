import type { Role } from '@prisma/client';
import type { DefaultSession } from 'next-auth';

// The JWT carries only the user id. Everything else on session.user is re-read
// from the database in the session callback (src/server/auth-options.ts), so a
// role or team change takes effect on the next request, not after the token expires.

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      role: Role;
      teamId: string | null;
      isPrimaryManager: boolean;
    } & DefaultSession['user'];
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id?: string;
  }
}
