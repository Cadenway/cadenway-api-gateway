import {
  EventPublisher,
  MessagingModule,
  type MessagingModuleOptions,
  type OutgoingEvent,
  type PublishedEvent,
} from '@cadenway/nest-messaging';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

/** Delay before a new attempt to open the broker connection after one failed, in milliseconds. */
export const MESSAGING_RETRY_DELAY_MS: number = 10_000;

/** An open broker connection: its publisher, and how to drain and close it. */
export interface MessagingSession {
  // #region Properties
  /** The publisher of the kit, bound to the connection. */
  readonly publisher: Pick<EventPublisher, 'publishEnvelope'>;

  /** Drains the connection and closes it. */
  readonly close: () => Promise<void>;
  // #endregion
}

/**
 * Function openMessagingSession
 *
 * @description
 * Opens the broker connection of `@cadenway/nest-messaging` in an application context of its
 * own, so that the HTTP application never waits for it: `MessagingModule` waits for the first
 * NATS connection (reconnecting forever) and checks that the events stream exists before its
 * providers exist. The promise settles once connected, or rejects when the server refuses the
 * credentials or the stream is missing. Closing the context runs the drain of the kit.
 *
 * @param {MessagingModuleOptions} options - Options of `MessagingModule.forRoot`.
 * @returns {Promise<MessagingSession>} The open session.
 */
export async function openMessagingSession(
  options: MessagingModuleOptions,
): Promise<MessagingSession> {
  const context = await NestFactory.createApplicationContext(MessagingModule.forRoot(options), {
    abortOnError: false,
  });
  return { publisher: context.get(EventPublisher), close: () => context.close() };
}

/** The broker connection is not open (yet): the publication failed without reaching NATS. */
export class MessagingNotConnectedError extends Error {
  // #region Constructor
  /** Builds the error, without any connection detail. */
  public constructor() {
    super('NATS is not connected.');
    this.name = 'MessagingNotConnectedError';
  }
  // #endregion
}

/**
 * Class BackgroundEventPublisher
 *
 * @description
 * The event publisher of the metering, whose broker connection opens in the background: `start`
 * returns at once, the HTTP application serves while NATS is unreachable, and every publication
 * before the connection is open fails with `MessagingNotConnectedError`, which the meter treats
 * as any failed attempt. When opening fails (refused credentials, missing stream) it is tried
 * again after `MESSAGING_RETRY_DELAY_MS`. Log lines name the failure only, never an address, a
 * user or a password.
 */
export class BackgroundEventPublisher implements Pick<EventPublisher, 'publishEnvelope'> {
  // #region Properties
  /** The open session, once connected. */
  private session: MessagingSession | undefined;

  /** Whether an opening is in progress. */
  private opening: boolean = false;

  /** The timer of the next opening, after a failure. */
  private retry: NodeJS.Timeout | undefined;

  /** Whether `stop` was called: nothing opens afterwards. */
  private stopped: boolean = false;

  /** Whether the broker connection is open. */
  public get connected(): boolean {
    return this.session !== undefined;
  }
  // #endregion

  // #region Constructor
  /**
   * Binds the way to open a session.
   *
   * @param {() => Promise<MessagingSession>} open - Opens the broker connection.
   * @param {number} retryDelayMs - Delay before a new opening after a failure, in milliseconds.
   * @param {Logger} logger - Logger of the connection state.
   */
  public constructor(
    private readonly open: () => Promise<MessagingSession>,
    private readonly retryDelayMs: number = MESSAGING_RETRY_DELAY_MS,
    private readonly logger: Logger = new Logger('ApiUsage'),
  ) {}
  // #endregion

  // #region Methods
  /** Starts opening the connection without waiting for it. */
  public start(): void {
    if (this.stopped || this.opening || this.session !== undefined) {
      return;
    }
    this.opening = true;
    this.open().then(
      (session: MessagingSession) => {
        this.opening = false;
        if (this.stopped) {
          void session.close().catch(() => undefined);
          return;
        }
        this.session = session;
        this.logger.log('api usage connected to NATS');
      },
      (error: unknown) => {
        this.opening = false;
        this.logger.warn(
          { reason: error instanceof Error ? error.name : 'unknown error' },
          'api usage cannot open NATS; trying again',
        );
        if (!this.stopped) {
          this.retry = setTimeout(() => {
            this.retry = undefined;
            this.start();
          }, this.retryDelayMs).unref();
        }
      },
    );
  }

  /**
   * Publishes through the open connection.
   *
   * @param {OutgoingEvent} event - The event, validated and routed.
   * @returns {Promise<PublishedEvent>} The acknowledgement of JetStream.
   * @throws {MessagingNotConnectedError} While the connection is not open.
   */
  public publishEnvelope(event: OutgoingEvent): Promise<PublishedEvent> {
    if (this.session === undefined) {
      return Promise.reject(new MessagingNotConnectedError());
    }
    return this.session.publisher.publishEnvelope(event);
  }

  /** Stops opening and drains the open connection, if any. */
  public async stop(): Promise<void> {
    this.stopped = true;
    if (this.retry !== undefined) {
      clearTimeout(this.retry);
      this.retry = undefined;
    }
    const session = this.session;
    this.session = undefined;
    if (session !== undefined) {
      await session.close();
    }
  }
  // #endregion
}
