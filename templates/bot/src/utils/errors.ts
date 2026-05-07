import { GrammyError, HttpError } from "grammy";

export function classifyError(err: unknown) {
  if (err instanceof GrammyError) {
    return { kind: "telegram" as const, code: err.error_code, message: err.description };
  }
  if (err instanceof HttpError) {
    return { kind: "network" as const, message: String(err.error) };
  }
  return { kind: "bug" as const, message: err instanceof Error ? err.message : String(err) };
}

/** Detect "user blocked the bot" — mark the user inactive so we don't try again. */
export function isUserUnreachable(err: unknown): boolean {
  if (!(err instanceof GrammyError)) return false;
  return err.error_code === 403;
}
