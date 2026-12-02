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
   * The oldest pending window was dropped because the instance already held the maximum number
   * of pending windows: its calls will never reach Billing.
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
   * @param {number} pendingWindows - Windows waiting for an acknowledgement.
   */
  publishingFailed(pendingWindows: number): void;

  /**
   * Method publishingRecovered
   *
   * @description
   * A publication succeeded after a failure.
   *
   * @param {number} pendingWindows - Windows still waiting for an acknowledgement.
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
