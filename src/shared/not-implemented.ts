/** Thrown by every placeholder in the scaffold until the issue that owns it fills it in. */
export class NotImplementedError extends Error {
  constructor(readonly what: string) {
    super(`Not implemented: ${what}`);
    this.name = 'NotImplementedError';
  }
}

/** Marks a function body that a later issue will write. `what` names the function and the issue. */
export function notImplemented(what: string): never {
  throw new NotImplementedError(what);
}

/** Like notImplemented, for functions that return a promise: it rejects instead of throwing. */
export function notImplementedAsync(what: string): Promise<never> {
  return Promise.reject(new NotImplementedError(what));
}
