// A finance GET must not replace confirmed writes performed while it ran.
export function createWriteFence() {
  let revision = 0;
  const active = new Set();
  return {
    start(id) { active.add(id); revision++; },
    finish(id) { if (active.delete(id)) revision++; },
    snapshot() { return { revision, writing: active.size > 0 }; },
    isStale(read) { return read.writing || active.size > 0 || read.revision !== revision; },
  };
}

// Direct HTTP finance mutations (including BillingPage) also count as writes.
export const httpWriteFence = createWriteFence();
