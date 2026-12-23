import axios, { AxiosError } from 'axios';

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1';

export const IS_MOCK_MODE =
  (import.meta.env.VITE_USE_MOCK_DATA ?? import.meta.env.VITE_USE_MOCK ?? 'true') !== 'false';

export interface NormalizedApiError {
  message: string;
  status?: number;
  code?: string;
}

export const SESSION_STORAGE_KEY = 'pulsetrack_auth_session';

export interface StoredSessionShape {
  token?: string;
  isDemoMode?: boolean;
}

export function getStoredSessionRaw(): string | null {
  try {
    return (
      localStorage.getItem(SESSION_STORAGE_KEY) ??
      sessionStorage.getItem(SESSION_STORAGE_KEY)
    );
  } catch {
    return null;
  }
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 12000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const rawSession = getStoredSessionRaw();
  if (rawSession) {
    try {
      const parsed = JSON.parse(rawSession) as StoredSessionShape;
      if (parsed.token && !parsed.isDemoMode) {
        config.headers.Authorization = `Bearer ${parsed.token}`;
      }
    } catch {
      // Ignore malformed stored session payload
    }
  }
  return config;
});

export function normalizeAxiosError(error: unknown): NormalizedApiError {
  if (axios.isAxiosError(error)) {
    const axiosErr = error as AxiosError<{ message?: string; detail?: string }>;
    const serverMessage =
      axiosErr.response?.data?.message ?? axiosErr.response?.data?.detail;
    return {
      message:
        serverMessage ||
        axiosErr.message ||
        'Unable to communicate with the fitness backend API.',
      status: axiosErr.response?.status,
      code: axiosErr.code,
    };
  }
  if (error instanceof Error) {
    return { message: error.message };
  }
  return { message: 'An unexpected error occurred.' };
}
