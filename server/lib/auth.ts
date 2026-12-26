import type { Request, Response } from 'express';

export function authenticateUser(req: Request, res: Response): string | null {
  const email = req.header('x-forwarded-email');
  if (email) return email;
  if (process.env.DATABRICKS_CLIENT_ID) {
    res.status(401).json({
      error: 'Missing x-forwarded-email. Databricks Apps should inject this header at the gateway.',
    });
    return null;
  }
  return 'local-dev-user';
}
