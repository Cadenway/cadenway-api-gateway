import type {
  EnabledSignInProviders,
  LinkedSignInProvider,
  LinkedSignInProviders,
} from '@cadenway/contracts/types/public/auth';

import type { EnabledSignInProviders as InternalEnabled } from '../../../../application/models/sign-in-providers/enabled-sign-in-providers.model.js';
import type { LinkedSignInProvider as InternalLinked } from '../../../../application/models/sign-in-providers/linked-sign-in-provider.model.js';
import type { LinkedSignInProviders as InternalLinkedList } from '../../../../application/models/sign-in-providers/linked-sign-in-providers.model.js';

/** Maps the configured providers to the public `EnabledSignInProviders`, member by member. */
export function toEnabledSignInProviders(enabled: InternalEnabled): EnabledSignInProviders {
  return { providers: enabled.providers.map(({ provider }) => ({ provider })) };
}

/** Maps a link to the public `LinkedSignInProvider`, member by member. */
export function toLinkedSignInProvider(link: InternalLinked): LinkedSignInProvider {
  return {
    provider: link.provider,
    accountLabel: link.accountLabel,
    enabled: link.enabled,
    linkedAt: link.linkedAt,
    lastUsedAt: link.lastUsedAt,
  };
}

/** Maps the card of the account to the public `LinkedSignInProviders`, member by member. */
export function toLinkedSignInProviders(linked: InternalLinkedList): LinkedSignInProviders {
  return { items: linked.items.map(toLinkedSignInProvider), hasPassword: linked.hasPassword };
}
