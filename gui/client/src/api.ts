// Typed calls to the bridge. Requests are same-origin JSON (the bridge refuses anything else).

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: unknown,
  ) {
    super(message);
  }
}

async function parse(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function errorText(body: unknown, status: number): string {
  if (body && typeof body === "object" && "error" in body && typeof (body as { error: unknown }).error === "string") {
    return (body as { error: string }).error;
  }
  return `HTTP ${status}`;
}

export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  const body = await parse(res);
  if (!res.ok) throw new ApiError(res.status, errorText(body, res.status), body);
  return body as T;
}

/** Throws ApiError on a non-2xx answer. */
export async function sendJson<T>(method: "POST" | "PUT", url: string, payload: unknown = {}): Promise<T> {
  const { ok, status, body } = await sendJsonRaw<T>(method, url, payload);
  if (!ok) throw new ApiError(status, errorText(body, status), body);
  return body;
}

/** Returns the status and body for any answer (used where a 4xx still carries a result). */
export async function sendJsonRaw<T>(method: "POST" | "PUT", url: string, payload: unknown = {}): Promise<{ ok: boolean; status: number; body: T }> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
  });
  return { ok: res.ok, status: res.status, body: (await parse(res)) as T };
}

export const post = <T,>(url: string, payload?: unknown) => sendJson<T>("POST", url, payload);
export const put = <T,>(url: string, payload?: unknown) => sendJson<T>("PUT", url, payload);
