import type { RunEvent } from "@luban/contracts";

type Listener = (event: RunEvent) => void;

export class EventBus {
  private byRun = new Map<string, Set<Listener>>();
  private all = new Set<Listener>();

  subscribe(runId: string, listener: Listener): () => void {
    let set = this.byRun.get(runId);
    if (!set) {
      set = new Set();
      this.byRun.set(runId, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) this.byRun.delete(runId);
    };
  }

  subscribeAll(listener: Listener): () => void {
    this.all.add(listener);
    return () => this.all.delete(listener);
  }

  publish(event: RunEvent): void {
    this.byRun.get(event.runId)?.forEach((listener) => listener(event));
    this.all.forEach((listener) => listener(event));
  }
}
