import type { Client } from '../../../../models/auth/client.model.js';

/** The redemption of a desktop sign-in handoff code in the desktop window. */
export interface RedeemDesktopHandoffInput {
  // #region Properties
  /** The single-use code. A secret: never logged. */
  readonly code: string;

  /** The verifier of the challenge of the code. A secret: never logged. */
  readonly codeVerifier: string;

  /** The address and User-Agent of the desktop window, which name the device of the session. */
  readonly client: Client;
  // #endregion
}
