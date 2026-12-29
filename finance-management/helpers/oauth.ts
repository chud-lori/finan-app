import crypto from 'crypto';
import type { Types } from 'mongoose';
import OAuthClient from '../models/oauthClient.model';
import OAuthToken from '../models/oauthToken.model';
import { PUBLIC_URL, SECRET_TOKEN } from '../config/keys';

export const ACCESS_TTL_MS  = 60 * 60 * 1000;
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const CODE_TTL_MS    = 60 * 1000;
// How long a dynamic client is kept once it holds no live token.
export const CLIENT_IDLE_MS = 30 * 24 * 60 * 60 * 1000;

export const ISSUER       = PUBLIC_URL.replace(/\/+$/, '');
export const MCP_RESOURCE = `${ISSUER}/mcp`;

export const SCOPES = {
  'finan:read': 'Read your transactions, categories, goals, net worth and monthly totals',
};

export const randomToken = () => crypto.randomBytes(32).toString('hex');
export const hashToken = (raw: string): string => crypto.createHash('sha256').update(raw).digest('hex');

const knownScopes = (scopes: string[]): string[] => [...new Set(scopes)].filter(scope => Object.hasOwn(SCOPES, scope));

// Older clients still name the retired write permission. Asking for it asks for read access.
export const requestableScopes = (scopes: string[]): string[] =>
  knownScopes(scopes.map(scope => (scope === 'finan:write' ? 'finan:read' : scope)));

export const parseScope = (raw: unknown): string[] => {
  const requested = String(raw || '').split(/\s+/).filter(Boolean);
  if (!requested.length) return ['finan:read'];
  return requestableScopes(requested);
};

// S256 only — OAuth 2.1 drops `plain`, and accepting it would make the
// challenge worthless against an intercepted code.
export const verifyPkce = (verifier: string | null | undefined, challenge: string | null | undefined): boolean => {
  if (!verifier || !challenge) return false;
  const computed = crypto.createHash('sha256').update(verifier).digest('base64url');
  const expected = Buffer.from(challenge);
  const actual = Buffer.from(computed);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
};

interface TokenPairGrant {
  user: Types.ObjectId | string;
  clientId: string;
  scope: string[];
  resource: string;
  authorisedAt?: Date;
  lastUsedAt?: Date | null;
}

export const issueTokenPair = async ({ user, clientId, scope: approved, resource, authorisedAt = new Date(), lastUsedAt = null }: TokenPairGrant) => {
  // Dropped, not mapped to read: this approval may never have shown the user read access.
  const scope = knownScopes(approved);
  const access = randomToken();
  const refresh = randomToken();
  const now = Date.now();
  // Revoking either half must kill the other, so they carry the same pair id.
  const pairId = randomToken();

  // Before the tokens exist, so a live refresh token never outlasts its client.
  await OAuthClient.updateOne(
    { clientId, registered: 'dynamic' },
    { $max: { expiresAt: new Date(now + REFRESH_TTL_MS + CLIENT_IDLE_MS) } },
  );
  await OAuthToken.create([
    { tokenHash: hashToken(access), type: 'access', user, clientId, scope, resource, pairId, authorisedAt, lastUsedAt, expiresAt: new Date(now + ACCESS_TTL_MS) },
    { tokenHash: hashToken(refresh), type: 'refresh', user, clientId, scope, resource, pairId, authorisedAt, lastUsedAt, expiresAt: new Date(now + REFRESH_TTL_MS) },
  ]);

  return {
    access_token: access,
    refresh_token: refresh,
    token_type: 'Bearer',
    expires_in: Math.floor(ACCESS_TTL_MS / 1000),
    scope: scope.join(' '),
  };
};

// Audience binding: a token minted for another resource is rejected here, which
// is what stops a token issued elsewhere being replayed against this server.
export const resolveAccessToken = async (raw: string | null | undefined, resource = MCP_RESOURCE) => {
  if (!raw) return null;
  const token = await OAuthToken.findOne({ tokenHash: hashToken(raw), type: 'access' }).lean();
  if (!token || token.revokedAt) return null;
  if (token.resource !== resource) return null;
  if (token.expiresAt.getTime() <= Date.now()) return null;
  return token;
};

const CONSENT_TTL_MS = 10 * 60 * 1000;

// The session cookie is SameSite=none in production, so a cross-site form could
// otherwise POST an approval using the victim's cookie. This binds the form to
// one session and one set of request parameters.
interface ConsentFields {
  sessionHash?: string;
  clientId?: string;
  codeChallenge?: string;
  scope?: string;
  redirectUri?: string;
  resource?: string;
}

const consentPayload = ({ sessionHash, clientId, codeChallenge, scope, redirectUri, resource }: ConsentFields): string =>
  [sessionHash, clientId, codeChallenge, scope, redirectUri, resource].map(v => String(v || '')).join('|');

export const consentToken = (fields: ConsentFields, expiresAt = Date.now() + CONSENT_TTL_MS): string => {
  // SECRET_TOKEN is optional in config/keys and listed in REQUIRED_IN_PRODUCTION, which exits before this runs.
  const mac = crypto.createHmac('sha256', SECRET_TOKEN as string)
    .update(`${consentPayload(fields)}|${expiresAt}`)
    .digest('hex');
  return `${expiresAt}.${mac}`;
};

// Everything the grant is built from is bound, not only the session. Binding a
// subset let a valid token be replayed with a wider scope, a different
// registered redirect_uri, or another resource.
export const verifyConsentToken = (token: unknown, fields: ConsentFields): boolean => {
  if (typeof token !== 'string') return false;
  const [rawExpiry, mac] = token.split('.');
  const expiresAt = Number(rawExpiry);
  if (!mac || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false;
  const expected = Buffer.from(consentToken(fields, expiresAt).split('.')[1]);
  const actual = Buffer.from(mac);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
};

export const protectedResourceMetadata = () => ({
  resource: MCP_RESOURCE,
  authorization_servers: [ISSUER],
  scopes_supported: Object.keys(SCOPES),
  bearer_methods_supported: ['header'],
  resource_documentation: `${ISSUER}/docs/mcp`,
});

export const authorizationServerMetadata = () => ({
  issuer: ISSUER,
  authorization_endpoint: `${ISSUER}/oauth/authorize`,
  token_endpoint: `${ISSUER}/oauth/token`,
  registration_endpoint: `${ISSUER}/oauth/register`,
  revocation_endpoint: `${ISSUER}/oauth/revoke`,
  scopes_supported: Object.keys(SCOPES),
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
});
