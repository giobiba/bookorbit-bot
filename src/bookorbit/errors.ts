/** BookOrbit answered with an error status. The client (#16) throws it for every non-2xx response. */
export class BookOrbitHttpError extends Error {
  constructor(
    readonly status: number,
    readonly method: string,
    readonly path: string,
  ) {
    super(`BookOrbit answered ${status} to ${method} ${path}`);
    this.name = 'BookOrbitHttpError';
  }
}
