import { apiClient } from './client';

// Keep the original Response readable for audio, streaming and custom error handling.
export async function sessionFetch(url: string, init: RequestInit): Promise<Response> {
  const token = apiClient.getCsrfToken();
  const response = await fetch(url, init);
  if (!response.ok && token === apiClient.getCsrfToken()) {
    let code: string | undefined;
    if (response.status === 403) {
      const failure = await response.clone().json().catch(() => null);
      code = failure?.error?.code;
    }
    apiClient.checkSession(response.status, code);
  }
  return response;
}
