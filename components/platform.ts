import { io } from 'socket.io-client';
import { statuses } from '@/shared/seed.mjs';
import type { Status } from '@/shared/types';

const apiOrigin = process.env.NEXT_PUBLIC_API_ORIGIN ?? '';
const socketOrigin = process.env.NEXT_PUBLIC_SOCKET_URL || apiOrigin;

export async function api<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${apiOrigin}/api${path}`, { ...options, headers, cache: 'no-store' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error ?? 'The ordering service is unavailable. Please try again.'), { status: response.status });
  return data as T;
}

export function connect(auth: Record<string, string> = {}) {
  const development = process.env.NODE_ENV === 'development' && typeof window !== 'undefined' && window.location.port === '3000'
    ? 'http://127.0.0.1:4000' : undefined;
  return io(socketOrigin || development, { auth, transports: ['websocket', 'polling'] });
}

export const money = (cents: number) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }).format(cents / 100);
export const dateTime = (date: string) => new Intl.DateTimeFormat('en-IE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Dublin' }).format(new Date(date));
export const clock = (date: string) => new Intl.DateTimeFormat('en-IE', { timeStyle: 'short', timeZone: 'Europe/Dublin' }).format(new Date(date));
export const message = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Please try again.';
export const statusLabel = (status: Status) => statuses[status];
export const body = (value: unknown) => JSON.stringify(value);
