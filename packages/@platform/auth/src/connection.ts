/**
 * One face for whoever checks passwords and keeps sessions. A product talks to an AuthConnection and never asks which
 * kind it got:
 * - `internal`: an outside identity owns the password, and a session needs its proof;
 * - `public`: the product owns its own accounts, and a signed-in session is enough.
 * The kind is chosen when the product is built. It is not a switch on a running site.
 *
 * Types only: no framework, no database client, no env reads. The product names its own request, client and cookie types.
 * Registration is not here yet; it joins when its code moves behind the connection.
 */
export type ConnectionTypes = {
  /** What a route handler receives. */
  request: unknown;
  /** A signed-in account as the product's auth server returns it. */
  user: { id: string };
  /** The database client of the current request, which knows the current session. */
  client: unknown;
  /** The database client that may delete accounts. */
  admin: unknown;
  /** Request and response of the page proxy, which may refresh session cookies. */
  pageRequest: unknown;
  pageResponse: unknown;
};

export type CredentialsOwner = 'product' | 'external';

/** Where this account resets its password. `product`: the product mails its own link. */
export type PasswordReset =
  | { owner: 'product' }
  /** The product mails `url` instead, after this sentence (once for the HTML part, once for the plain part). */
  | { owner: 'external'; url: string; mail: { html: string; text: string } };

export type AccountDeletion =
  | {
      ok: true;
      /** What was removed, counted by kind. */
      removed: Record<string, number>;
      /** What happens to the outside account. Null when there is none. */
      external: { state: 'kept' | 'scheduled' | 'none'; deletionAt: string | null } | null;
    }
  /** Nothing was deleted, or the deletion stopped. `error` is shown to the person. */
  | { ok: false; status: number; error: string };

export interface ConnectionSession<T extends ConnectionTypes> {
  /** Page layouts. Returns when the page may be shown; otherwise leaves for the sign-in screen. */
  enforcePage(user: T['user']): Promise<void>;
  /** API routes. Null when the request may continue, else the refusal to return. */
  refuseRequest(request: { headers: { get(name: string): string | null } }, client: T['client'], user: T['user']): Promise<Response | null>;
  /** Server actions of the signed-in account. */
  allowAction(): Promise<boolean>;
  /** Page proxy: keeps a session that is still valid from running out. */
  renew(request: T['pageRequest'], response: T['pageResponse'], client: T['client'], user: T['user']): Promise<void>;
  /** Ends what the connection itself keeps. The product drops its own session separately. */
  end(): Promise<void>;
}

export interface AuthConnection<T extends ConnectionTypes = ConnectionTypes> {
  readonly kind: 'internal' | 'public';
  /** Who checks credentials right now. With `external`, the product's own passkey, backup code and QR sign-in are closed. */
  credentialsOwner(): Promise<CredentialsOwner>;
  /** The password form of the sign-in screen. */
  signInWithPassword(request: T['request']): Promise<Response>;
  changePassword(request: T['request']): Promise<Response>;
  passwordReset(user: T['user']): Promise<PasswordReset>;
  /** Tells the outside account first, if there is one. If that fails, nothing is deleted. */
  deleteAccount(input: { admin: T['admin']; userId: string; email: string }): Promise<AccountDeletion>;
  readonly session: ConnectionSession<T>;
}

/** Words and links for the screens. Kept apart from AuthConnection so a browser bundle can hold it. */
export type AuthConnectionText = {
  /** Sign-in error code (as in /login?e=…) → what the person reads. */
  errors: Readonly<Record<string, string>>;
  /** Shown with a link, for the one error code that means: an account, but no membership. Null when there is no such state. */
  noMembership: { code: string; text: string; linkText: string; href: string } | null;
  /** A sign-in method the product has, but the connection does not accept. */
  methodUnavailable: string;
  /** Reset screen, when this password belongs outside. Null when every password is the product's own. */
  externalReset: { text: string; linkText: string } | null;
  /** The outside account page. Null when there is none. */
  account: { href: string; label: string; hint: string } | null;
};
