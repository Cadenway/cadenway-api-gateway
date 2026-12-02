import { Logger } from '@nestjs/common';

import type { ApiUsageMonitor } from '../../../application/ports/outbound/logging/api-usage/api-usage-monitor.port.js';

/**
 * Function createApiUsageMonitorAdapter
 *
 * @description
 * Writes the operational signals of the metering as log lines of the kit's logger, with counts
 * only: no organization, token or user id, no address. A dropped or abandoned window is a `warn`
 * because those calls never reach Billing; an outage is reported once, and its end once.
 *
 * @param {Logger} logger - Logger of the metering; a `Logger('ApiUsage')` when omitted.
 * @returns {ApiUsageMonitor} The adapter.
 */
export function createApiUsageMonitorAdapter(
  logger: Logger = new Logger('ApiUsage'),
): ApiUsageMonitor {
  return {
    windowDropped(calls: number): void {
      logger.warn({ droppedCalls: calls }, 'api usage window dropped: too many pending windows');
    },
    publishingFailed(pendingWindows: number): void {
      logger.warn({ pendingWindows }, 'api usage cannot be published; windows kept pending');
    },
    publishingRecovered(pendingWindows: number): void {
      logger.log({ pendingWindows }, 'api usage published again');
    },
    windowsAbandoned(windows: number, calls: number): void {
      logger.warn(
        { abandonedWindows: windows, droppedCalls: calls },
        'api usage windows abandoned on shutdown',
      );
    },
  };
}
