import type { Client } from '../../../../models/sign-in-providers/client.model.js';

/** A link receipt to redeem for the account and the session of the request. */
export interface FinishSignInProviderLinkInput {
  // #region Properties
  /** Id of the account (a UUID), as the introspection returned it. */
  readonly userId: string;

  /** Id of the session (a UUID), which must be the session that started the flow. */
  readonly sessionId: string;

  /** Opaque single-use receipt, read from its HTTP-only cookie only. Never logged. */
  readonly receipt: string;

  /** The browser of the link. */
  readonly client: Client;
  // #endregion
}
