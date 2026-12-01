import { CONFIG } from '@cadenway/nest-common';
import type { FactoryProvider } from '@nestjs/common';

import { OrganizationServiceClient } from '../../../../../../clients/organization-service.client.js';
import { StorageServiceClient } from '../../../../../../clients/storage-service.client.js';
import { TaskServiceClient } from '../../../../../../clients/task-service.client.js';
import type { AppConfig } from '../../../../../../config/app-config.js';
import type { LargestAttachmentCursor } from '../../../../application/ports/outbound/crypto/attachment/largest-attachment-cursor.port.js';
import type { LargestAttachmentRegistry } from '../../../../application/ports/outbound/storage-service/attachment/largest-attachment-registry.port.js';
import { ListLargestAttachments } from '../../../../application/use-cases/queries/attachment/list-largest-attachments/list-largest-attachments.use-case.js';
import { AesGcmLargestAttachmentCursor } from '../../../../infrastructure/adapters/crypto/attachment/aes-gcm-largest-attachment-cursor.adapter.js';
import { createLargestAttachmentRegistry } from '../../../../infrastructure/adapters/storage-service/attachment/largest-attachment-registry.adapter.js';

const LARGEST_ATTACHMENT_REGISTRY = Symbol('LargestAttachmentRegistry');
const LARGEST_ATTACHMENT_CURSOR = Symbol('LargestAttachmentCursor');

/** Binds `GET /v1/attachments/largest` to organization-service, storage-service, task-service and its cursor key. */
export const largestAttachmentsProviders: readonly FactoryProvider[] = [
  {
    provide: LARGEST_ATTACHMENT_REGISTRY,
    inject: [OrganizationServiceClient, StorageServiceClient, TaskServiceClient],
    useFactory: createLargestAttachmentRegistry,
  },
  {
    provide: LARGEST_ATTACHMENT_CURSOR,
    inject: [CONFIG],
    useFactory: (config: Pick<AppConfig, 'INTERNAL_TOKEN_PRIVATE_JWK'>): LargestAttachmentCursor =>
      new AesGcmLargestAttachmentCursor(
        Buffer.from(config.INTERNAL_TOKEN_PRIVATE_JWK.d, 'base64url'),
      ),
  },
  {
    provide: ListLargestAttachments,
    inject: [LARGEST_ATTACHMENT_REGISTRY, LARGEST_ATTACHMENT_CURSOR],
    useFactory: (
      registry: LargestAttachmentRegistry,
      cursors: LargestAttachmentCursor,
    ): ListLargestAttachments => new ListLargestAttachments(registry, cursors),
  },
];
