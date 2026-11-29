/**
 * Runs CGO3 CGI requests one at a time. Each task gets an AbortSignal that
 * fires after the timeout, so a silent camera cannot block the queue.
 */
export class CgiQueue {
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly timeoutMs: number) {}

  run<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const result = this.chain.then(async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error(`timed out after ${this.timeoutMs} ms`)), this.timeoutMs);
      try {
        return await task(controller.signal);
      } finally {
        clearTimeout(timer);
      }
    });
    this.chain = result.catch(() => undefined);
    return result;
  }
}
