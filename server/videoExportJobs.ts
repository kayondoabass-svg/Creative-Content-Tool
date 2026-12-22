import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { randomUUID } from "crypto";

export type VideoExportMode = "ai-clip" | "slideshow";
export type VideoExportStatus = "queued" | "running" | "completed" | "failed";

export interface VideoExportJob {
  id: string;
  userId: string;
  mode: VideoExportMode;
  status: VideoExportStatus;
  stage: string;
  percent: number;
  filename: string;
  mimeType: string;
  filePath?: string;
  fileSize?: number;
  error?: string;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
}

export interface VideoExportJobPublic {
  jobId: string;
  mode: VideoExportMode;
  status: VideoExportStatus;
  stage: string;
  percent: number;
  filename: string;
  mimeType: string;
  fileSize?: number;
  error?: string;
  downloadUrl?: string;
  previewUrl?: string;
  expiresAt: string;
}

const DEFAULT_TTL_MS = 15 * 60 * 1000; // 15 minutes
const CLEANUP_INTERVAL_MS = 2 * 60 * 1000;

export class VideoExportJobManager {
  private readonly jobs = new Map<string, VideoExportJob>();
  private readonly activeByUser = new Map<string, string>();
  private readonly baseDir: string;
  private readonly ttlMs: number;
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(opts: { baseDir?: string; ttlMs?: number; startSweeper?: boolean } = {}) {
    this.baseDir = opts.baseDir ?? path.join(os.tmpdir(), "brightboard-video-exports");
    this.ttlMs = opts.ttlMs ?? DEFAULT_TTL_MS;
    if (opts.startSweeper !== false) {
      this.cleanupTimer = setInterval(() => {
        void this.sweepExpired();
      }, CLEANUP_INTERVAL_MS);
      this.cleanupTimer.unref?.();
    }
  }

  hasActiveJob(userId: string): boolean {
    const activeId = this.activeByUser.get(userId);
    if (!activeId) return false;
    const job = this.jobs.get(activeId);
    if (!job || job.status === "completed" || job.status === "failed") {
      this.activeByUser.delete(userId);
      return false;
    }
    return true;
  }

  createJob(userId: string, mode: VideoExportMode, filename: string): VideoExportJob {
    if (this.hasActiveJob(userId)) {
      throw new Error("ACTIVE_EXPORT_IN_PROGRESS");
    }
    const now = Date.now();
    const id = randomUUID();
    const job: VideoExportJob = {
      id,
      userId,
      mode,
      status: "queued",
      stage: mode === "ai-clip" ? "Starting AI Motion Video..." : "Starting Slideshow MP4 export...",
      percent: 5,
      filename,
      mimeType: "video/mp4",
      createdAt: now,
      updatedAt: now,
      expiresAt: now + this.ttlMs,
    };
    this.jobs.set(id, job);
    this.activeByUser.set(userId, id);
    return job;
  }

  async allocateOutputPath(jobId: string): Promise<string> {
    await fs.promises.mkdir(this.baseDir, { recursive: true, mode: 0o700 });
    return path.join(this.baseDir, `${jobId}.mp4`);
  }

  updateProgress(jobId: string, stage: string, percent: number): void {
    const job = this.jobs.get(jobId);
    if (!job || job.status === "completed" || job.status === "failed") return;
    job.status = "running";
    job.stage = stage;
    job.percent = Math.max(1, Math.min(99, Math.round(percent)));
    job.updatedAt = Date.now();
  }

  completeJob(jobId: string, filePath: string, fileSize: number, mimeType = "video/mp4"): void {
    const job = this.jobs.get(jobId);
    if (!job) return;
    job.status = "completed";
    job.stage = "Video ready to preview and download!";
    job.percent = 100;
    job.filePath = filePath;
    job.fileSize = fileSize;
    job.mimeType = mimeType;
    job.updatedAt = Date.now();
    job.expiresAt = Date.now() + this.ttlMs;
    if (this.activeByUser.get(job.userId) === jobId) {
      this.activeByUser.delete(job.userId);
    }
  }

  failJob(jobId: string, errorMessage: string): void {
    const job = this.jobs.get(jobId);
    if (!job) return;
    job.status = "failed";
    job.stage = "Export failed";
    job.error = errorMessage;
    job.updatedAt = Date.now();
    job.expiresAt = Date.now() + Math.min(this.ttlMs, 5 * 60 * 1000);
    if (this.activeByUser.get(job.userId) === jobId) {
      this.activeByUser.delete(job.userId);
    }
  }

  getJobForUser(jobId: string, userId: string): VideoExportJob | null {
    const job = this.jobs.get(jobId);
    if (!job) return null;
    if (job.userId !== userId) return null;
    if (Date.now() > job.expiresAt) {
      void this.deleteJob(jobId);
      return null;
    }
    return job;
  }

  toPublic(job: VideoExportJob): VideoExportJobPublic {
    const base: VideoExportJobPublic = {
      jobId: job.id,
      mode: job.mode,
      status: job.status,
      stage: job.stage,
      percent: job.percent,
      filename: job.filename,
      mimeType: job.mimeType,
      fileSize: job.fileSize,
      error: job.error,
      expiresAt: new Date(job.expiresAt).toISOString(),
    };
    if (job.status === "completed") {
      base.downloadUrl = `/api/video/exports/${encodeURIComponent(job.id)}/download`;
      base.previewUrl = `/api/video/exports/${encodeURIComponent(job.id)}/download?inline=1`;
    }
    return base;
  }

  async deleteJob(jobId: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) return;
    this.jobs.delete(jobId);
    if (this.activeByUser.get(job.userId) === jobId) {
      this.activeByUser.delete(job.userId);
    }
    if (job.filePath) {
      await fs.promises.unlink(job.filePath).catch(() => {});
    }
  }

  async sweepExpired(now = Date.now()): Promise<number> {
    let removed = 0;
    for (const [id, job] of Array.from(this.jobs.entries())) {
      if (now > job.expiresAt) {
        await this.deleteJob(id);
        removed++;
      }
    }
    return removed;
  }

  stop(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }
}

export const videoExportJobManager = new VideoExportJobManager();
