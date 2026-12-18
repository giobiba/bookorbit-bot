/** BookOrbit answered with an error status. The client throws it for every non-2xx response it can't map. */
export class BookOrbitHttpError extends Error {
  constructor(
    readonly status: number,
    readonly method: string,
    readonly path: string,
    /** BookOrbit's own code for the refusal, such as `API_KEY_READ_ONLY`, when it sends one. */
    readonly errorCode?: string,
  ) {
    super(
      `BookOrbit answered ${status} to ${method} ${path}${errorCode === undefined ? '' : ` (${errorCode})`}`,
    );
    this.name = 'BookOrbitHttpError';
  }
}

/** BookOrbit answered 2xx, but not with the shape the client expects: its API has changed. */
export class BookOrbitResponseError extends Error {
  constructor(
    readonly method: string,
    readonly path: string,
    options?: { cause?: unknown },
  ) {
    super(`BookOrbit sent an unexpected response to ${method} ${path}`, options);
    this.name = 'BookOrbitResponseError';
  }
}
