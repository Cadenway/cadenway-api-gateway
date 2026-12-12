import type { FactoryProvider } from '@nestjs/common';

import { CountDesktopHandoffRedemption } from '../../../../application/use-cases/commands/addresses/count-desktop-handoff-redemption/count-desktop-handoff-redemption.use-case.js';
import type { RequestCounter } from '../../../../application/ports/outbound/counters/requests/request-counter.port.js';
import type { AddressPseudonymizer } from '../../../../application/ports/outbound/pseudonyms/addresses/address-pseudonymizer.port.js';
import { ADDRESS_PSEUDONYMIZER } from '../../../tokens/addresses/address-pseudonymizer.token.js';
import { DESKTOP_HANDOFF_REDEMPTION_COUNTER } from '../../../tokens/addresses/desktop-handoff-redemption-counter.token.js';

/** Binds the count of the desktop handoff redemptions to its counter and the pseudonymizer. */
export const countDesktopHandoffRedemptionProvider: FactoryProvider<CountDesktopHandoffRedemption> =
  {
    provide: CountDesktopHandoffRedemption,
    inject: [DESKTOP_HANDOFF_REDEMPTION_COUNTER, ADDRESS_PSEUDONYMIZER],
    useFactory: (
      counter: RequestCounter,
      pseudonymizer: AddressPseudonymizer,
    ): CountDesktopHandoffRedemption => new CountDesktopHandoffRedemption(counter, pseudonymizer),
  };
