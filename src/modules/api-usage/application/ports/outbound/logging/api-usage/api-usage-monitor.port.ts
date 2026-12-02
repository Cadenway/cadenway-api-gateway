/**
 * Interface ApiUsageMonitor
 *
 * @description
 * Outgoing port of the operational signals of the metering. Every signal carries counts only:
 * no organization, token or user id, so no log line identifies a customer.
 */
export interface ApiUsageMonitor {
  // #region Methods
  /**
   * Method windowDropped
   *
   * @description
   * The oldest window was dropped beyond a cap: the most failed windows kept for a later attempt,
   * or the most unacknowledged windows of the instance. Its calls will never reach Billing.
   *
   * @param {number} calls - Calls of the dropped window.
   */
  windowDropped(calls: number): void;

  /**
   * Method publishingFailed
   *
   * @description
   * A publication failed after the previous ones succeeded: the broker or the stream is
   * unavailable. Signalled once per outage, not once per attempt.
   *
   * @param {number} pendingWindows - Windows whose publication failed, kept for a later attempt.
   */
  publishingFailed(pendingWindows: number): void;

  /**
   * Method publishingRecovered
   *
   * @description
   * A publication succeeded after a failure.
   *
   * @param {number} pendingWindows - Failed windows still waiting for a later attempt.
   */
  publishingRecovered(pendingWindows: number): void;

  /**
   * Method windowsAbandoned
   *
   * @description
   * The instance stopped with windows that JetStream had not acknowledged within the flush
   * budget: their calls are lost.
   *
   * @param {number} windows - Abandoned windows.
   * @param {number} calls - Their calls.
   */
  windowsAbandoned(windows: number, calls: number): void;
  // #endregion
}
