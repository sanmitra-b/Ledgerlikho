import { OAuth2Client } from 'google-auth-library';

export interface VerifiedGoogleIdentity {
  googleSub: string;
  email: string;
  displayName: string;
}

export type GoogleTokenVerifier = (idToken: string) => Promise<VerifiedGoogleIdentity>;

export class AuthVerificationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 401) {
    super(message);
    this.name = 'AuthVerificationError';
    this.statusCode = statusCode;
  }
}

export function getConfiguredGoogleClientId(): string | null {
  const raw =
    process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() ||
    process.env.VITE_GOOGLE_CLIENT_ID?.trim() ||
    '';
  return raw.length > 0 ? raw : null;
}

export function createGoogleIdTokenVerifier(): GoogleTokenVerifier {
  const client = new OAuth2Client();

  return async (idToken: string): Promise<VerifiedGoogleIdentity> => {
    const clientId = getConfiguredGoogleClientId();
    if (!clientId) {
      throw new AuthVerificationError(
        'Google Sign-In is not configured on this server (set GOOGLE_OAUTH_CLIENT_ID).',
        503
      );
    }

    if (!idToken || idToken.trim().length < 20) {
      throw new AuthVerificationError('Missing or malformed Google ID token.', 401);
    }

    try {
      const ticket = await client.verifyIdToken({
        idToken: idToken.trim(),
        audience: clientId,
      });
      const payload = ticket.getPayload();
      if (!payload || !payload.sub || !payload.email) {
        throw new AuthVerificationError('Google ID token did not contain required identity claims.', 401);
      }
      if (payload.email_verified !== true) {
        throw new AuthVerificationError('Google account email must be verified.', 403);
      }

      const email = payload.email.trim().toLowerCase();
      const displayName =
        (payload.name && payload.name.trim()) ||
        email.split('@')[0] ||
        'Company Member';

      return {
        googleSub: payload.sub,
        email,
        displayName,
      };
    } catch (err) {
      if (err instanceof AuthVerificationError) throw err;
      throw new AuthVerificationError('Invalid or expired Google Sign-In token.', 401);
    }
  };
}
