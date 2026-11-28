export interface NumericDraftValidationOptions {
  min: number;
  max: number;
  integer?: boolean;
  rangeError?: string;
}

export type NumericDraftResult =
  | { ok: true; value: number }
  | { ok: false; error: string };

/**
 * Parses and validates a string draft from numeric form inputs, allowing empty
 * or `0` drafts while editing and producing clear inline validation errors.
 */
export function parseNumericDraft(
  rawDraft: string,
  {
    min,
    max,
    integer = true,
    rangeError,
  }: NumericDraftValidationOptions,
): NumericDraftResult {
  const trimmed = rawDraft.trim();
  const fallbackError = rangeError ?? `Enter a number from ${min} to ${max}.`;

  if (!trimmed) {
    return { ok: false, error: fallbackError };
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return { ok: false, error: fallbackError };
  }

  if (integer && !Number.isInteger(parsed)) {
    return { ok: false, error: `Enter a whole number from ${min} to ${max}.` };
  }

  if (parsed < min || parsed > max) {
    return { ok: false, error: fallbackError };
  }

  return { ok: true, value: parsed };
}
