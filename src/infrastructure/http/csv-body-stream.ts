import { outsideContract } from '../../problems/upstream-answer.js';

/**
 * Function readCsvBody
 *
 * @description
 * Reads the CSV body an internal service streams, chunk by chunk and unchanged, and cancels it
 * when the reader stops early (a client that went away, a failed write). A body that breaks off
 * becomes `503 upstream.failed` naming the service, never the bytes already read.
 *
 * @param {ReadableStream<Uint8Array>} body - The upstream body.
 * @param {string} service - Name of the called service, as `details.service`.
 * @param {string} operation - `operationId` of the call.
 * @returns {AsyncGenerator<Uint8Array>} The chunks, in order.
 */
export async function* readCsvBody(
  body: ReadableStream<Uint8Array>,
  service: string,
  operation: string,
): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  let done = false;
  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch {
        throw outsideContract(service, operation, 'an interrupted CSV body');
      }
      if (chunk.done) {
        done = true;
        return;
      }
      yield chunk.value;
    }
  } finally {
    if (!done) void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
