import { getWorkspaceClient } from '@databricks/appkit';

const workspaceClient = getWorkspaceClient({});

export async function getDatabricksToken(): Promise<string> {
  const headers = new Headers();
  await workspaceClient.config.authenticate(headers);
  const authHeader = headers.get('Authorization');
  if (!authHeader) {
    throw new Error('Failed to get Databricks token. Check your credentials or set DATABRICKS_TOKEN.');
  }
  return authHeader.replace(/^Bearer\s+/i, '');
}

export async function servingEndpointsBaseUrl(): Promise<string> {
  const host = await workspaceClient.config.getHost();
  return `${host.toString().replace(/\/+$/, '')}/serving-endpoints`;
}
