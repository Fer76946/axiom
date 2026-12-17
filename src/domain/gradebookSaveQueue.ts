import type { GradebookData, GradebookDocument } from "./gradebook.ts";
export type SaveJob = { id: string; revision: number | null; data: GradebookData; version: number };
// Serialize writes and keep only the latest waiting snapshot per book. Responses
// from earlier writes can update a revision without replacing newer local edits.
export class GradebookSaveQueue {
  private pendingJobs = new Map<string, SaveJob>();
  private revisions = new Map<string, number>();
  private running = false;
  private failure: unknown = null;
  private waiters: { resolve: () => void; reject: (error: unknown) => void }[] = [];
  private readonly save: (id: string, revision: number | null, data: GradebookData) => Promise<GradebookDocument>;
  private callbacks: {
    saved: (job: SaveJob, document: GradebookDocument) => void;
    error: (job: SaveJob, error: unknown) => void;
    saving: (active: boolean) => void;
  };
  constructor(save: GradebookSaveQueue["save"], callbacks: GradebookSaveQueue["callbacks"] = { saved: () => {}, error: () => {}, saving: () => {} }) {
    this.save = save; this.callbacks = callbacks;
  }
  connect(callbacks: GradebookSaveQueue["callbacks"]) { this.callbacks = callbacks; }
  get pending() { return this.running || this.pendingJobs.size > 0; }
  enqueue(job: SaveJob) {
    if (job.revision !== null && job.revision > (this.revisions.get(job.id) ?? 0)) this.revisions.set(job.id, job.revision);
    this.pendingJobs.set(job.id, job);
    this.failure = null;
    void this.run();
  }
  discard(id: string) {
    if (this.running) throw new Error("Wait for the current save to finish before reloading.");
    this.pendingJobs.delete(id); this.revisions.delete(id);
    if (!this.pendingJobs.size) this.failure = null;
  }
  flush(): Promise<void> {
    if (this.failure) return Promise.reject(this.failure);
    if (!this.pending) return Promise.resolve();
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }
  retry() { this.failure = null; void this.run(); return this.flush(); }
  private async run() {
    if (this.running) return;
    this.running = true; this.callbacks.saving(true);
    while (this.pendingJobs.size) {
      const [id, job] = this.pendingJobs.entries().next().value!;
      this.pendingJobs.delete(id);
      try {
        const result = await this.save(id, this.revisions.get(id) ?? job.revision, job.data);
        this.revisions.set(id, result.revision);
        this.callbacks.saved(job, result);
      } catch (cause) {
        if (!this.pendingJobs.has(id)) this.pendingJobs.set(id, job);
        this.failure = cause; this.callbacks.error(job, cause); break;
      }
    }
    this.running = false; this.callbacks.saving(false);
    const waiters = this.waiters.splice(0);
    for (const waiter of waiters) { if (this.failure) waiter.reject(this.failure); else waiter.resolve(); }
  }
}
