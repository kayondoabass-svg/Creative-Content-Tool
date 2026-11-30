import { AsyncLocalStorage } from "node:async_hooks";
type GenerationContext = {deadline: number; images: Map<string, Promise<unknown>>; imageCalls: number; abort: AbortController; jobId?: string; contentType?: string};
const deadlines = new AsyncLocalStorage<GenerationContext>();
export const generationDeadline = () => deadlines.getStore()?.abort.signal.aborted ? 0 : deadlines.getStore()?.deadline ?? Infinity;
export const generationAbortSignal = () => deadlines.getStore()?.abort.signal;
export function currentGenerationInfo() {
  const context = deadlines.getStore();
  return context ? {jobId: context.jobId, contentType: context.contentType} : {};
}
export function recordImageGeneration() {
  const context = deadlines.getStore();
  if (context) context.imageCalls++;
}
export const generatedImageCount = () => deadlines.getStore()?.imageCalls ?? 0;
export async function memoizeGenerationImage<T>(key: string, create: () => Promise<T>): Promise<T> {
  const context = deadlines.getStore();
  if (!context) return create();
  let result = context.images.get(key);
  if (!result) {
    result = create();
    context.images.set(key, result);
  }
  return result as Promise<T>;
}
export function assertGenerationActive() {
  if (Date.now() >= generationDeadline()) throw new Error("Generation reached its time limit. No incomplete result was saved. Please try a smaller request.");
}
export function runGeneration<T>(fn: () => Promise<T>, info: {jobId?: string; contentType?: string} = {}) {
  // Finish before the existing queue's five-minute failsafe. Shared across all
  // provider calls and repairs; retries cannot start another full time budget.
  const context = {deadline: Date.now() + 240_000, images: new Map<string, Promise<unknown>>(), imageCalls: 0, abort: new AbortController(), ...info};
  return deadlines.run(context, async () => {
    try { return await fn(); }
    catch (error) { context.abort.abort(); throw error; }
  });
}
