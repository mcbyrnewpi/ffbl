import { NextResponse } from 'next/server';
import { z } from 'zod';

// One error shape for every route: { error: string, code: string, issues? }.
// `error` stays a plain string because existing client components read `data.error`.

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly issues?: unknown
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const unauthorized = (message = 'Sign in required.') => new HttpError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'You do not have access to this.') => new HttpError(403, 'FORBIDDEN', message);
export const notFound = (message = 'Not found.') => new HttpError(404, 'NOT_FOUND', message);
export const badRequest = (message: string) => new HttpError(400, 'BAD_REQUEST', message);
export const conflict = (message: string) => new HttpError(409, 'CONFLICT', message);

/** Parse and validate a JSON request body. Throws a 400 HttpError listing the invalid fields. */
export async function parseBody<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw badRequest('Request body must be valid JSON.');
  }

  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new HttpError(400, 'INVALID_BODY', 'Invalid request.', z.flattenError(result.error).fieldErrors);
  }
  return result.data;
}

/**
 * Wrap a route handler: HttpErrors become their status and the standard shape.
 * Anything else is logged server-side and returned as a generic 500, so internal
 * messages (Prisma errors, stack details) never reach the client (PLAN API10).
 */
export function route<Args extends unknown[]>(handler: (...args: Args) => Promise<Response>) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (err) {
      if (err instanceof HttpError) {
        return NextResponse.json(
          { error: err.message, code: err.code, ...(err.issues ? { issues: err.issues } : {}) },
          { status: err.status }
        );
      }
      console.error('Unhandled route error:', err);
      return NextResponse.json({ error: 'Something went wrong.', code: 'INTERNAL' }, { status: 500 });
    }
  };
}
