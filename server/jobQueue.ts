import { randomUUID } from "crypto";
import { sanitizeTeacherError } from "./gemini-errors";

export type JobStatus = "queued" | "processing" | "complete" | "error";

export interface Job {
  id: string;
  status: JobStatus;
  queuePosition: number;
  step: string;
  percent: number;
  result?: any;
  error?: string;
  limitReached?: boolean;
  limitType?: string;
  createdAt: number;
  updatedAt: number;
  resultId?: number;
}

export interface JobPersistence {
  save(job: Job, ownerId: string, instanceId: string): Promise<void>;
  read(id: string, ownerId: string): Promise<{job: Job; instanceId: string} | undefined>;
  result(id: number, ownerId: string): Promise<any | undefined>;
}

export class JobQueue {
  private jobs = new Map<string, Job>();
  private owners = new Map<string, string>();
  private queue: Array<{ jobId: string; fn: () => Promise<any> }> = [];
  private running = 0;
  private maxConcurrent: number;
  private readonly instanceId = randomUUID();
  private persistence?: JobPersistence;

  constructor(maxConcurrent = 20, private readonly jobTimeoutMs = 5 * 60 * 1000) {
    this.maxConcurrent = maxConcurrent;
    setInterval(() => this.cleanup(), 10 * 60 * 1000).unref();
  }

  usePersistence(persistence: JobPersistence) {
    this.persistence = persistence;
  }

  async persistJob(id: string) {
    const job = this.jobs.get(id);
    const owner = this.owners.get(id);
    if (job && owner && this.persistence) await this.persistence.save(job, owner, this.instanceId);
  }

  async getOwnedJobForRequest(id: string, userId: string): Promise<Job | undefined> {
    if (!userId) return undefined;
    let job = this.getOwnedJob(id, userId);
    if (!job && this.persistence) {
      const saved = await this.persistence.read(id, userId);
      if (!saved) return undefined;
      job = saved.job;
      if (saved.instanceId !== this.instanceId && (job.status === "queued" || job.status === "processing")) {
        job = {...job, status: "error", percent: 0, step: "Generation interrupted",
          error: "The server restarted during generation. Check Recent creations for any saved result before retrying."};
        await this.persistence.save(job, userId, this.instanceId);
      }
    }
    if (job?.status === "complete" && job.resultId && this.persistence) {
      const result = await this.persistence.result(job.resultId, userId);
      if (!result) return {...job, status: "error", percent: 0, error: "This saved creation expired or was deleted. Please generate a new copy."};
      return {...job, result};
    }
    return job;
  }

  createJob(ownerId: string): string {
    if (!ownerId) throw new Error("A job owner is required");
    const id = randomUUID();
    this.owners.set(id, ownerId);
    const position = this.queue.length + 1;
    this.jobs.set(id, {
      id,
      status: "queued",
      queuePosition: position,
      step: position > 1 ? `You are #${position} in queue — almost there!` : "Starting up...",
      percent: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    return id;
  }

  getJob(id: string): Job | undefined {
    return this.jobs.get(id);
  }

  getOwnedJob(id: string, userId: string): Job | undefined {
    if (!userId || this.owners.get(id) !== userId) return undefined;
    return this.jobs.get(id);
  }

  updateJob(id: string, updates: Partial<Job>) {
    const job = this.jobs.get(id);
    if (job) {
      Object.assign(job, updates, { updatedAt: Date.now() });
      // Finished content already lives in PostgreSQL. Retaining every native
      // 4K deck here for 30 minutes exhausted small servers after a few jobs.
      if (this.persistence && job.result && Number.isInteger(job.result.id)) {
        job.resultId = job.result.id;
        delete job.result;
      }
    }
  }

  async enqueue(jobId: string, fn: () => Promise<any>): Promise<void> {
    this.queue.push({ jobId, fn });
    this.updateQueuePositions();
    this.processNext();
  }

  private updateQueuePositions() {
    this.queue.forEach((item, idx) => {
      const pos = idx + 1;
      this.updateJob(item.jobId, {
        queuePosition: pos,
        step: `You are #${pos} in queue — almost there!`,
      });
    });
  }

  private async processNext() {
    if (this.running >= this.maxConcurrent || this.queue.length === 0) return;

    const item = this.queue.shift()!;
    this.running++;
    this.updateQueuePositions();

    this.updateJob(item.jobId, {
      status: "processing",
      step: "AI is working on your content...",
      percent: 8,
      queuePosition: 0,
    });

    // 5-minute timeout failsafe — marks the job as failed if AI hangs
    const JOB_TIMEOUT_MS = this.jobTimeoutMs;
    const timeoutHandle = setTimeout(() => {
      const job = this.jobs.get(item.jobId);
      if (job && job.status === "processing") {
        this.updateJob(item.jobId, {
          status: "error",
          step: "Generation timed out — please try again",
          error: "The AI took too long to respond. Please try again.",
          percent: 0,
        });
        void this.persistJob(item.jobId).catch(() => {
          console.error("[GenerationJobs] Could not persist timed-out job status.");
        });
      }
    }, JOB_TIMEOUT_MS);

    try {
      const result = await item.fn();
      clearTimeout(timeoutHandle);
      // A timed-out request must not later become a successful request.
      if (this.jobs.get(item.jobId)?.status !== "processing") return;
      if (!result?.error && !result?.limitReached) {
        const saved = result?.data;
        if (!saved || typeof saved.content !== "string" || !saved.content.trim() ||
            !Number.isInteger(saved.id) || saved.userId !== this.owners.get(item.jobId)) {
          throw new Error("Generation did not return a saved result for your account. Please try again.");
        }
      }
      this.updateJob(item.jobId, {
        status: "complete",
        step: "Content ready!",
        percent: 100,
        result: result?.data,
        limitReached: result?.limitReached,
        limitType: result?.limitType,
        error: result?.error ? sanitizeTeacherError(result.error, item.jobId) : undefined,
      });
      await this.persistJob(item.jobId);
    } catch (err: any) {
      clearTimeout(timeoutHandle);
      if (this.jobs.get(item.jobId)?.status !== "processing") return;
      this.updateJob(item.jobId, {
        status: "error",
        step: "Generation failed",
        error: sanitizeTeacherError(err, item.jobId),
        percent: 0,
      });
      await this.persistJob(item.jobId).catch(() => {
        console.error("[GenerationJobs] Could not persist terminal job status.");
      });
    } finally {
      this.running--;
      this.processNext();
    }
  }

  private cleanup() {
    const now = Date.now();
    const maxAge = 30 * 60 * 1000;
    for (const [id, job] of this.jobs.entries()) {
      if ((job.status === "complete" || job.status === "error") && now - job.updatedAt > maxAge) {
        this.jobs.delete(id);
        this.owners.delete(id);
      }
    }
  }

  get stats() {
    return {
      running: this.running,
      queued: this.queue.length,
      maxConcurrent: this.maxConcurrent,
      totalJobs: this.jobs.size,
    };
  }
}

// One active teaching document on the 1 GB shared VPS; other users queue rather
// than multiplying full-document/image memory. Native resolution is unchanged.
export const jobQueue = new JobQueue(1);
