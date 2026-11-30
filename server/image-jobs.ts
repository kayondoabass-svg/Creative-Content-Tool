// Shared across nested slide/chart jobs; never launch 26 providers at once.
let active = 0;
const waiting: Array<{weight: number; enter: () => void}> = [];
function drain() {
  while (waiting.length && active + waiting[0].weight <= 3) {
    const next = waiting.shift()!;
    active += next.weight;
    next.enter();
  }
}
export async function withImageSlot<T>(work: () => Promise<T>, weight: 1 | 3 = 1): Promise<T> {
  await new Promise<void>(resolve => {
    waiting.push({weight, enter: resolve});
    drain();
  });
  try { return await work(); }
  finally { active -= weight; drain(); }
}

// Keep native image decoding/formatting inside a separate bounded section.
// This must NOT use provider slots: precision charts start nested providers.
let processing = Promise.resolve();
export async function withIllustrationSlot<T>(work: () => Promise<T>): Promise<T> {
  const previous = processing;
  let release!: () => void;
  processing = new Promise<void>(resolve => { release = resolve; });
  await previous;
  try { return await work(); }
  finally { release(); }
}
