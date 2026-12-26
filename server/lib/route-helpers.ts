import type { Response } from 'express';

export function parsePositiveIntParam(value: string | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null;

  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647) return null;

  return id;
}

export function isPgError(err: unknown, code: string): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === code;
}

export function sendValidationError(res: Response, error: { issues: Array<{ message: string }> }): void {
  res.status(400).json({ error: error.issues[0]?.message ?? 'Invalid request' });
}
