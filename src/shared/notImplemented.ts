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
