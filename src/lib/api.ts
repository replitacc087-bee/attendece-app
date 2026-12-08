export interface BrandingInfo {
  institute_name: string;
  logo_data_url: string | null;
  logo_version: number;
  address: string;
  contact_number: string;
  email: string;
  website: string;
  principal_name: string;
  academic_session: string;
  working_days: string;
  timezone: string;
  is_configured: number;
  attendance_edit_hours?: number;
  session_timeout_minutes?: number;
}

export interface AuthUser {
  id: number;
  staff_code: string | null;
  full_name: string;
  username: string;
  email: string;
  phone: string;
  designation: string;
  role: 'admin' | 'sub_admin' | 'teacher';
  whatsapp_permission: number;
  is_active: number;
}

export interface AuthParent {
  id: number;
  phone_key: string;
  display_phone: string;
  parent_name: string;
  must_change_passcode: number;
  is_active: number;
  role: 'parent';
}

export type AuthPrincipal = AuthUser | AuthParent;

// Keep session token strictly in JS memory (never localStorage/sessionStorage)
let memoryToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setUnauthorizedHandler(cb: () => void): void {
  onUnauthorizedCallback = cb;
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const res = await fetch(url, { ...options, headers });
  if (res.status === 401 && memoryToken && onUnauthorizedCallback) {
    memoryToken = null;
    onUnauthorizedCallback();
  }

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as { error?: string };
      if (data.error) errMsg = data.error;
    }
    throw new Error(errMsg);
  }

  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function downloadAuthenticatedFile(url: string, filename: string): Promise<void> {
  const headers = new Headers();
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}
