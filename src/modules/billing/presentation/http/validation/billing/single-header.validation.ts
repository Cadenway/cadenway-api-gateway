import type { Request } from 'express';
import type { z } from 'zod';

import { toRequestHeader } from '../../../../../../presentation/http/mappers/request-headers.mapper.js';

/**
 * Reads one required request header against the validator of its public operation. A repeated
 * header reaches the validator as a list and is refused like a missing or malformed one:
 * `400 request.invalid` with an issue on the header, before any upstream call.
 *
 * @param {Request} request - The public request.
 * @param {string} name - Name of the header, as the contract writes it.
 * @param {TSchema} schema - Validator of the header in the public contract.
 * @returns {z.output<TSchema>} The validated value.
 */
export function singleHeader<TSchema extends z.ZodType>(
  request: Request,
  name: string,
  schema: TSchema,
): z.output<TSchema> {
  const values = request.headersDistinct[name.toLowerCase()];
  return toRequestHeader(name, schema, values?.length === 1 ? values[0] : values);
}
