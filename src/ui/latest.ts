// Writes only the newest value. While one write runs, a newer value replaces the one waiting, so a burst of
// changes (every keystroke) ends with the last value written soon after the burst instead of a long queue.
// A failed write is dropped; the next value is still written.
export function createLatestWriter<T>(write: (value: T) => Promise<unknown>): (value: T) => void {
  let running = false;
  let waiting: { value: T } | undefined;
  async function drain() {
    running = true;
    while (waiting) {
      const { value } = waiting;
      waiting = undefined;
      try { await write(value); } catch { /* the next value is written anyway */ }
    }
    running = false;
  }
  return (value) => {
    waiting = { value };
    if (!running) void drain();
  };
}
