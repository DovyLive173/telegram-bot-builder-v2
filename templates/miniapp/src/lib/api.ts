import { retrieveRawInitData } from "@telegram-apps/sdk-react";

export class ApiError extends Error {
  constructor(public status: number, public code: string, public body: unknown) {
    super(`API ${status}: ${code}`);
  }
}

const API_BASE = import.meta.env.VITE_API_BASE ?? "{{WEBHOOK_URL}}";

let jwt: string | null = null;
let jwtExpiresAt = 0;

function initData(): string {
  const raw = retrieveRawInitData();
  if (!raw) throw new Error("Open this app inside Telegram to authenticate.");
  return raw;
}

async function authenticate(): Promise<void> {
  const res = await fetch(`${API_BASE}/api/auth`, {
    method: "POST",
    headers: { Authorization: `tma ${initData()}` },
  });
  if (!res.ok) throw new ApiError(res.status, "auth_failed", await res.text());
  const body = (await res.json()) as { jwt: string; expires_in: number };
  jwt = body.jwt;
  jwtExpiresAt = Date.now() + body.expires_in * 1000 - 60_000; // refresh 1 min early
}

async function authHeader(): Promise<string> {
  // For now, send raw initData on every call. To enable JWT swap, set
  // VITE_USE_JWT=1 and implement /api/auth on the bot side.
  if (import.meta.env.VITE_USE_JWT) {
    if (!jwt || Date.now() >= jwtExpiresAt) await authenticate();
    return `Bearer ${jwt}`;
  }
  return `tma ${initData()}`;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: await authHeader(),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && import.meta.env.VITE_USE_JWT) {
    // JWT expired mid-flight; re-auth once
    jwt = null;
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: await authHeader(),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }
  if (!res.ok) {
    let errBody: unknown;
    try { errBody = await res.json(); } catch { errBody = await res.text(); }
    throw new ApiError(res.status, (errBody as any)?.error ?? "http_error", errBody);
  }
  return res.json() as Promise<T>;
}
