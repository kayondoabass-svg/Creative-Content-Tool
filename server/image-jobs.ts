// Shared across nested slide/chart jobs; never launch 26 providers at once.
let active = 0;
const waiting: Array<() => void> = [];
export async function withImageSlot<T>(work: () => Promise<T>): Promise<T> {
  await new Promise<void>(resolve => {
    const enter = () => { active++; resolve(); };
    if (active < 3) enter(); else waiting.push(enter);
  });
  try { return await work(); }
  finally { active--; waiting.shift()?.(); }
}
