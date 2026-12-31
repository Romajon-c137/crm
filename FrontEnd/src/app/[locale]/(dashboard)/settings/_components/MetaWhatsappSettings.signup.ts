type LoginOptions = {
  config_id: string;
  auth_type: "rerequest";
  response_type: "code";
  override_default_response_type: true;
  extras: { sessionInfoVersion: "3"; setup: Record<string, never>; version?: "v4"; featureType?: "whatsapp_business_app_onboarding" };
};

type FacebookSdk = {
  init(options: { appId: string; version: string; xfbml: boolean }): void;
  login(
    callback: (response?: { authResponse?: { code?: string } }) => void,
    options: LoginOptions,
  ): void;
};

type NumberIds = { coexistence?: boolean; phoneNumberId: string; wabaId: string };

const origins = new Set(["https://www.facebook.com", "https://web.facebook.com"]);

export function runEmbeddedSignup(
  target: EventTarget,
  facebook: Pick<FacebookSdk, "login">,
  configId: string,
  signal: AbortSignal,
  timeout = 30 * 60 * 1000,
  coexistence = false,
  progress?: (step: "ids" | "code" | "waiting") => void,
): Promise<NumberIds & { code: string }> {
  return new Promise((resolve, reject) => {
    progress?.("waiting");
    let ids: NumberIds | undefined;
    let code: string | undefined;
    let settled = false;
    const timeoutId = setTimeout(() => fail(new Error("timedOut")), timeout);

    function cleanup() {
      settled = true;
      clearTimeout(timeoutId);
      target.removeEventListener("message", receive);
      signal.removeEventListener("abort", cancel);
    }
    function fail(error: Error) {
      if (settled) return;
      cleanup();
      reject(error);
    }
    function cancel() {
      fail(new DOMException("Signup cancelled", "AbortError"));
    }
    function complete() {
      if (settled || !code || !ids) return;
      cleanup();
      resolve({ ...ids, code });
    }
    function receive(event: Event) {
      const { origin, data } = event as MessageEvent;
      if (!origins.has(origin)) return;
      try {
        const message = typeof data === "string" ? JSON.parse(data) : data;
        if (message?.type !== "WA_EMBEDDED_SIGNUP") return;
        if (message.event === "CANCEL") return fail(new Error("cancelled"));
        if (message.event === "ERROR") return fail(new Error("signupFailed"));
        const app = message.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING";
        if (app && !coexistence) return fail(new Error("signupFailed"));
        if (!app && message.event !== "FINISH") return;
        const { phone_number_id: phoneNumberId, waba_id: wabaId } = message.data ?? {};
        if (typeof phoneNumberId !== "string" || !/^\d{1,32}$/.test(phoneNumberId) ||
            typeof wabaId !== "string" || !/^\d{1,32}$/.test(wabaId)) return;
        progress?.("ids");
        // FINISH can be generic. Preserve the requested mode for server-side phone checks.
        ids = { phoneNumberId, wabaId, ...(coexistence ? { coexistence: true } : {}) };
        complete();
      } catch {
        // The SDK shares this window with other postMessage integrations.
      }
    }

    if (signal.aborted) return cancel();
    signal.addEventListener("abort", cancel, { once: true });
    target.addEventListener("message", receive);
    try {
      facebook.login((response) => {
        if (settled) return;
        const result = response?.authResponse?.code;
        if (typeof result !== "string" || !result) return fail(new Error("cancelled"));
        progress?.("code");
        code = result;
        complete();
      }, {
        config_id: configId,
        auth_type: "rerequest",
        response_type: "code",
        override_default_response_type: true,
        extras: {
          sessionInfoVersion: "3",
          setup: {},
          ...(coexistence
            ? { version: "v4" as const, featureType: "whatsapp_business_app_onboarding" as const }
            : {}),
        },
      });
    } catch {
      fail(new Error("signupFailed"));
    }
  });
}

const sdkWindow = () => window as Window & { FB?: FacebookSdk; fbAsyncInit?: () => void };
let sdkPromise: Promise<FacebookSdk> | undefined;
let initializedApp: string | undefined;

export async function prepareFacebookSdk(appId: string) {
  const target = sdkWindow();
  sdkPromise ??= new Promise<FacebookSdk>((resolve, reject) => {
    const script = document.createElement("script");
    const previous = target.fbAsyncInit;
    const timeout = setTimeout(fail, 20_000);
    function cleanup() {
      clearTimeout(timeout);
      if (target.fbAsyncInit === ready) target.fbAsyncInit = previous;
    }
    function fail() {
      cleanup();
      script.remove();
      reject(new Error("sdkFailed"));
    }
    function ready() {
      if (!target.FB?.login) return fail();
      cleanup();
      resolve(target.FB);
      previous?.();
    }
    target.fbAsyncInit = ready;
    script.onerror = fail;
    script.src = "https://connect.facebook.net/en_US/sdk.js";
    script.async = true;
    document.head.append(script);
  }).catch((error: unknown) => {
    sdkPromise = undefined;
    throw error;
  });
  const sdk = await sdkPromise;
  if (initializedApp !== appId) {
    sdk.init({appId, version: "v25.0", xfbml: false});
    initializedApp = appId;
  }
  return sdk;
}
