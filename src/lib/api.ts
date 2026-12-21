import axios, { AxiosError, AxiosRequestConfig, CanceledError, InternalAxiosRequestConfig } from "axios";
import { isLocaleRoot, stripLocale } from "@/i18n/pathname";
import {
  activeWorkspaceContext,
  currentCrmDestination,
  currentLocalePath,
  stopWorkspaceContext,
  WORKSPACE_CONTEXT_ERROR,
  WORKSPACE_CONTEXT_HEADER,
} from "@/lib/workspace-session";
import { workspaceDestination, workspaceRequestScope } from "@/lib/workspace-routing";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"
).replace(/\/$/, "");
const baseUrl = `${API_BASE_URL}/`;

export type WorkspaceRequestConfig = AxiosRequestConfig & {
  redirectOnUnauthorized?: boolean;
};

type RetryConfig = InternalAxiosRequestConfig & WorkspaceRequestConfig & {
  _retry?: boolean;
  workspaceSignal?: AbortSignal;
};

export const axiosInstance = axios.create({
  baseURL: baseUrl,
  timeout: 10000,
  headers: {
    "Content-Type": "application/json",
  },
  withCredentials: true,
});

axiosInstance.interceptors.request.use((config: RetryConfig) => {
  const scope = workspaceRequestScope(config.method ?? "get", config.url ?? "");
  if (scope === "account") {
    config.headers.delete(WORKSPACE_CONTEXT_HEADER);
  } else if (scope === "workspace") {
    const workspace = activeWorkspaceContext();
    if (!workspace) throw new CanceledError("No active workspace context");
    config.headers.set(WORKSPACE_CONTEXT_HEADER, workspace.context);
    config.workspaceSignal = workspace.signal;
    config.signal = config.signal
      ? AbortSignal.any([config.signal as AbortSignal, workspace.signal])
      : workspace.signal;
  }
  return config;
});

// refreshClient uses the same baseURL, no need for long timeout
const refreshClient = axios.create({
  baseURL: baseUrl,
  withCredentials: true,
  timeout: 10000,
});

let isRefreshing = false;
let failedQueue: Array<{
  resolve: (value?: unknown) => void;
  reject: (reason?: unknown) => void;
}> = [];

async function refreshAccessToken() {
  if (typeof navigator !== "undefined" && navigator.locks) {
    await navigator.locks.request("crm-refresh-token", async () => {
      try {
        // Another tab may have refreshed the shared cookies while we waited.
        await refreshClient.get("auth/workspaces");
      } catch (error) {
        if (!axios.isAxiosError(error) || error.response?.status !== 401) throw error;
        await refreshClient.post("auth/refresh-token", {});
      }
    });
    return;
  }
  await refreshClient.post("auth/refresh-token", {});
}

const processQueue = (error: unknown) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve();
    }
  });
  failedQueue = [];
};

function redirectToLogin(request: RetryConfig) {
  if (typeof window === "undefined" || request.redirectOnUnauthorized === false) return;
  const route = stripLocale(window.location.pathname).pathname;
  if (isLocaleRoot(window.location.pathname) || route === "/login") return;
  stopWorkspaceContext("login");
  const currentNext = new URLSearchParams(window.location.search).get("next");
  const next = currentCrmDestination() ?? workspaceDestination(currentNext);
  window.location.replace(currentLocalePath(next ? `/login?next=${encodeURIComponent(next)}` : "/login"));
}

axiosInstance.interceptors.response.use(
  (response) => {
    if ((response.config as RetryConfig).workspaceSignal?.aborted) {
      throw new CanceledError("Workspace context changed");
    }
    return response;
  },
  async (error: AxiosError<{ code?: string }>) => {
    const originalRequest = error.config as RetryConfig | undefined;
    if (originalRequest?.workspaceSignal?.aborted) {
      throw new CanceledError("Workspace context changed");
    }
    if (originalRequest?.workspaceSignal && error.response?.status === 409 &&
        error.response.data?.code === WORKSPACE_CONTEXT_ERROR) {
      stopWorkspaceContext();
      throw new CanceledError("Workspace context changed");
    }

    // Not a 401 error, no config, or it's a login/register request -> reject normally
    if (
      !originalRequest ||
      error.response?.status !== 401 ||
      originalRequest.url?.includes("auth/login") ||
      originalRequest.url?.includes("auth/register")
    ) {
      return Promise.reject(error);
    }

    // If refresh-token request itself is 401, or already retried -> logout
    if (
      originalRequest.url?.includes("auth/refresh-token") ||
      originalRequest._retry
    ) {
      isRefreshing = false;
      processQueue(error);
      redirectToLogin(originalRequest);
      return Promise.reject(error);
    }

    // If refreshing, push request to queue
    if (isRefreshing) {
      return new Promise((resolve, reject) => {
        failedQueue.push({ resolve, reject });
      })
        .then(() => {
          // Mark _retry AFTER queue resolved
          // to avoid wrong redirect if this retry also 401
          originalRequest._retry = true;
          return axiosInstance(originalRequest);
        })
        .catch((err) => Promise.reject(err));
    }

    // Start refresh
    originalRequest._retry = true;
    isRefreshing = true;

    try {
      await refreshAccessToken();
      processQueue(null);
      return axiosInstance(originalRequest);
    } catch (refreshError) {
      processQueue(refreshError);
      redirectToLogin(originalRequest);
      return Promise.reject(refreshError);
    } finally {
      isRefreshing = false;
    }
  },
);
