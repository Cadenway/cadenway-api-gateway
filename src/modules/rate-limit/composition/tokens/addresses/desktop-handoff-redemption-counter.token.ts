/**
 * Constant DESKTOP_HANDOFF_REDEMPTION_COUNTER
 *
 * @description
 * Injection token of the `RequestCounter` port bound to the quota of the desktop handoff
 * redemptions, per client address.
 *
 * @type {unique symbol}
 */
export const DESKTOP_HANDOFF_REDEMPTION_COUNTER: unique symbol = Symbol(
  'DesktopHandoffRedemptionCounter',
);
