export interface PendingLookup<Result> {
  controller: AbortController;
  result: Promise<Result>;
  subscribers: number;
}

const aborted = { kind: 'aborted' } as const;

export function subscribeToLookup<T>(
  lookup: PendingLookup<T>,
  remove: () => void,
  signal?: AbortSignal,
): Promise<T | typeof aborted> {
  lookup.subscribers++;
  return new Promise((resolve, reject) => {
    signal?.addEventListener('abort', cancel, { once: true });
    void lookup.result.then(
      (result) => finish(() => resolve(result)),
      (error: unknown) => finish(() => reject(error)),
    );

    function finish(settle: () => void) {
      signal?.removeEventListener('abort', cancel);
      if (signal?.aborted) return;
      lookup.subscribers--;
      settle();
    }

    function cancel() {
      lookup.subscribers--;
      if (lookup.subscribers === 0) {
        lookup.controller.abort();
        remove();
      }
      resolve(aborted);
    }
  });
}
