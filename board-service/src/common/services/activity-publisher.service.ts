import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model } from 'mongoose';
import { ActivityClient } from '../clients/activity.client';
import { ActivityEventPayload } from '../interfaces/activity-event.interface';
import {
  ActivityOutboxEntity,
  ActivityOutboxStatus,
} from '../schemas/activity-outbox.schema';

const MAX_DELIVERY_ATTEMPTS = 10;
const FLUSH_BATCH_SIZE = 20;

@Injectable()
export class ActivityPublisherService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ActivityPublisherService.name);
  private timer: NodeJS.Timeout | null = null;
  private flushing = false;

  constructor(
    private readonly activityClient: ActivityClient,
    @InjectModel(ActivityOutboxEntity.name)
    private readonly outboxModel: Model<ActivityOutboxEntity>,
  ) {}

  onModuleInit(): void {
    const intervalMs = Number(process.env.ACTIVITY_OUTBOX_INTERVAL_MS ?? 15000);
    if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
      return;
    }
    this.timer = setInterval(() => {
      void this.flushPending();
    }, intervalMs);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async publish(event: ActivityEventPayload): Promise<void> {
    try {
      await this.activityClient.send(event);
    } catch (error: unknown) {
      this.logger.warn(
        `Activity ${event.eventId} queued for retry: ${this.describe(error)}`,
      );
      await this.enqueue(event, error);
    }
  }

  async queue(event: ActivityEventPayload, session: ClientSession): Promise<void> {
    await this.outboxModel.create([{
      eventId: event.eventId,
      payload: event,
      status: ActivityOutboxStatus.PENDING,
      nextAttemptAt: new Date(),
    }], { session });
  }

  async flushPending(): Promise<number> {
    if (this.flushing) {
      return 0;
    }
    this.flushing = true;
    let delivered = 0;
    try {
      const pending = await this.outboxModel
        .find({
          status: ActivityOutboxStatus.PENDING,
          nextAttemptAt: { $lte: new Date() },
        })
        .sort({ nextAttemptAt: 1 })
        .limit(FLUSH_BATCH_SIZE)
        .exec();

      for (const entry of pending) {
        try {
          await this.activityClient.send(entry.payload);
          await this.outboxModel.deleteOne({ _id: entry._id }).exec();
          delivered += 1;
        } catch (error: unknown) {
          entry.attempts += 1;
          entry.lastError = this.describe(error);
          entry.nextAttemptAt = this.nextAttempt(entry.attempts);
          if (entry.attempts >= MAX_DELIVERY_ATTEMPTS) {
            entry.status = ActivityOutboxStatus.FAILED;
          }
          await entry.save();
        }
      }
    } catch (error: unknown) {
      this.logger.error(`Activity outbox flush failed: ${this.describe(error)}`);
    } finally {
      this.flushing = false;
    }
    return delivered;
  }

  private async enqueue(
    event: ActivityEventPayload,
    error: unknown,
  ): Promise<void> {
    try {
      await this.outboxModel.updateOne(
        { eventId: event.eventId },
        {
          $setOnInsert: {
            eventId: event.eventId,
            payload: event,
            status: ActivityOutboxStatus.PENDING,
            attempts: 1,
            nextAttemptAt: this.nextAttempt(1),
            lastError: this.describe(error),
          },
        },
        { upsert: true },
      );
    } catch (storeError: unknown) {
      this.logger.error(
        `Activity ${event.eventId} could not be queued: ${this.describe(storeError)}`,
      );
    }
  }

  private nextAttempt(attempts: number): Date {
    const delayMs = Math.min(5 * 60 * 1000, 2 ** attempts * 1000);
    return new Date(Date.now() + delayMs);
  }

  private describe(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
