// Errors raised by sources, mapped from rpc error codes and transport failures.
export type SourceErrorCode = "source_unavailable" | "timeout" | "not_found" | "bad_path" | "outside_root" | "bad_request" | "io" | "internal";

export class SourceError extends Error {
  override name = "SourceError";
  constructor(readonly code: SourceErrorCode, message: string) {
    super(message);
  }
}

/** True when the error means the source as a whole cannot be reached (vs. one bad file). */
export function isUnavailable(e: unknown): boolean {
  return e instanceof SourceError && (e.code === "source_unavailable" || e.code === "timeout");
}
