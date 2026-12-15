/** Only transport outages are recoverable; authorization and protocol failures are not. */
export class PbosRuntimeUnavailableError extends Error {
  constructor() {
    super("PBOS activation is temporarily unavailable.");
    this.name = "PbosRuntimeUnavailableError";
  }
}
