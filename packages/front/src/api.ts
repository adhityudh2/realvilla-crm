/** Small fetch wrapper for the CRM API. Sessions live in an httpOnly cookie. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    /** The rest of the error body, such as the matching records of a duplicate. */
    public details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers: {
      'X-Requested-With': 'realvilla-crm',
      ...(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      // A proxy or gateway page (HTML) instead of the API's JSON: report it as a plain error, never as a parse crash.
      if (!res.ok) throw new ApiError(res.status, 'UNAVAILABLE', res.status >= 500 ? 'SERVER_UNAVAILABLE' : res.statusText);
      throw new ApiError(res.status, 'BAD_RESPONSE', 'BAD_RESPONSE');
    }
  }
  if (!res.ok) {
    const message = Array.isArray(data?.message) ? data.message.join(' ') : (data?.message ?? res.statusText);
    throw new ApiError(res.status, data?.code ?? 'ERROR', message, data && typeof data === 'object' ? data : {});
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
  /** Sends files as multipart form data. */
  form: <T>(path: string, body: FormData) => request<T>('POST', path, body),
};
