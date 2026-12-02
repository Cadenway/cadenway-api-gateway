import type { ApiUsageRecord } from '../../../../models/api-usage/api-usage-record.model.js';

/**
 * Interface ApiUsagePublisher
 *
 * @description
 * Outgoing port of the metering: publishes one closed window as `api-usage.recorded.v1` to the
 * events stream, directly, without an outbox. The JetStream message id is the record `id`, so
 * the same record published again inside the deduplication window of the stream is stored once.
 */
export interface ApiUsagePublisher {
  // #region Methods
  /**
   * Method publish
   *
   * @description
   * Sends the record once and waits for the acknowledgement of JetStream.
   *
   * @param {ApiUsageRecord} record - The closed window.
   * @returns {Promise<void>} Resolves once JetStream acknowledged the record.
   * @throws {Error} When the broker or the stream cannot be reached in time, or refuses the
   * record; the caller keeps the record and tries again with the same `id`.
   */
  publish(record: ApiUsageRecord): Promise<void>;
  // #endregion
}
