import { Job, Queue, Worker } from 'bullmq';
import { FailedJobStatus, Prisma } from '@prisma/client';
import { env } from '../../config/env.js';
import { log } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { sendSandboxNotification } from './sandbox-provider.js';

export const NOTIFICATION_QUEUE_NAME = 'fincore-notifications';

export interface NotificationJobData {
  idempotencyKey: string;
  channel: 'EMAIL' | 'SMS';
  recipient: string;
  subject?: string;
  body: string;
}

export function createNotificationQueue() {
  return new Queue<NotificationJobData>(NOTIFICATION_QUEUE_NAME, {
    connection: { url: env.REDIS_URL },
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: 500,
    },
  });
}

export async function processNotificationJob(job: Pick<Job<NotificationJobData>, 'id' | 'name' | 'data' | 'attemptsMade'>) {
  return sendSandboxNotification({
    channel: job.data.channel,
    recipient: job.data.recipient,
    subject: job.data.subject,
    body: job.data.body,
  });
}

export async function recordExhaustedJob(
  queueName: string,
  jobId: string,
  jobName: string,
  payload: unknown,
  errorMessage: string,
  attemptsMade: number,
) {
  await prisma.failedJob.create({
    data: {
      queueName,
      jobId,
      jobName,
      payload: payload as Prisma.InputJsonValue,
      errorMessage,
      attemptsMade,
      status: FailedJobStatus.FAILED,
    },
  });
}

export function startNotificationWorker() {
  const worker = new Worker<NotificationJobData>(
    NOTIFICATION_QUEUE_NAME,
    async (job) => processNotificationJob(job),
    { connection: { url: env.REDIS_URL } },
  );

  worker.on('failed', async (job, err) => {
    log('error', 'bullmq_job_failed', {
      queue: NOTIFICATION_QUEUE_NAME,
      jobId: job?.id,
      attemptsMade: job?.attemptsMade,
      error: err.message,
    });
    if (job && job.attemptsMade >= (job.opts.attempts ?? 3)) {
      await recordExhaustedJob(
        NOTIFICATION_QUEUE_NAME,
        String(job.id ?? 'unknown'),
        job.name,
        job.data,
        err.message,
        job.attemptsMade,
      );
    }
  });

  return worker;
}
