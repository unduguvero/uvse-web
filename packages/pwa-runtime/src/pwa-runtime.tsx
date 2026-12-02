"use client";

import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface PwaRuntimeProps {
  appId: "uvse-admin" | "uvse-client" | "uvse-studio";
  children: ReactNode;
}

const SAFE_BUILD_LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function isBeforeInstallPromptEvent(
  event: Event,
): event is BeforeInstallPromptEvent {
  return "prompt" in event && "userChoice" in event;
}

export function PwaRuntime({ appId, children }: PwaRuntimeProps) {
  const [online, setOnline] = useState<boolean | null>(null);
  const [installed, setInstalled] = useState(false);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [serviceWorkerMessage, setServiceWorkerMessage] = useState("");
  const [updateMessage, setUpdateMessage] = useState("");
  const [installMessage, setInstallMessage] = useState("");
  const offlineNotice = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const updateOnlineStatus = () => setOnline(navigator.onLine);
    updateOnlineStatus();
    window.addEventListener("online", updateOnlineStatus);
    window.addEventListener("offline", updateOnlineStatus);

    return () => {
      window.removeEventListener("online", updateOnlineStatus);
      window.removeEventListener("offline", updateOnlineStatus);
    };
  }, []);

  useEffect(() => {
    if (online === false) {
      const activeElement = document.activeElement;
      previousFocus.current =
        activeElement instanceof HTMLElement && activeElement !== document.body
          ? activeElement
          : null;
      offlineNotice.current?.focus();
    } else if (online === true && previousFocus.current?.isConnected) {
      previousFocus.current.focus();
      previousFocus.current = null;
    }
  }, [online]);

  useEffect(() => {
    setInstalled(window.matchMedia("(display-mode: standalone)").matches);

    const onInstallPrompt = (event: Event) => {
      if (!isBeforeInstallPromptEvent(event)) {
        return;
      }

      event.preventDefault();
      setInstallPrompt(event);
    };
    const onAppInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) {
      setServiceWorkerMessage(
        "Offline support is unavailable in this browser. The app remains online-only.",
      );
      return;
    }

    if (!window.isSecureContext) {
      setServiceWorkerMessage(
        "Offline support requires HTTPS or a trusted localhost connection.",
      );
      return;
    }

    const environment = process.env.NEXT_PUBLIC_APP_ENV ?? "";
    const release = process.env.NEXT_PUBLIC_RELEASE_ID ?? "";
    const isProductionBuild = process.env.NODE_ENV === "production";
    if (
      (isProductionBuild && (!environment || !release)) ||
      (environment && !SAFE_BUILD_LABEL.test(environment)) ||
      (release && !SAFE_BUILD_LABEL.test(release))
    ) {
      setServiceWorkerMessage(
        "Offline support is disabled because this build has no valid public environment and release identifiers.",
      );
      return;
    }

    const cacheEnvironment = environment || "local";
    const cacheRelease = release || "development";
    const scriptUrl = new URL("/sw.js", window.location.origin);
    scriptUrl.searchParams.set("environment", cacheEnvironment);
    scriptUrl.searchParams.set("release", cacheRelease);

    let disposed = false;

    const observeRegistration = (current: ServiceWorkerRegistration) => {
      if (current.waiting && navigator.serviceWorker.controller) {
        setWaitingWorker(current.waiting);
      }

      current.addEventListener("updatefound", () => {
        const installing = current.installing;
        if (!installing) {
          return;
        }

        installing.addEventListener("statechange", () => {
          if (
            installing.state === "installed" &&
            navigator.serviceWorker.controller
          ) {
            setWaitingWorker(current.waiting);
          }
        });
      });
    };

    navigator.serviceWorker
      .register(scriptUrl, { scope: "/", updateViaCache: "none" })
      .then((current) => {
        if (disposed) {
          return;
        }
        observeRegistration(current);
      })
      .catch(() => {
        if (!disposed) {
          setServiceWorkerMessage(
            "Offline support could not be registered. Continue using the app online.",
          );
        }
      });

    return () => {
      disposed = true;
    };
  }, []);

  const installApp = async () => {
    if (!installPrompt) {
      return;
    }

    const prompt = installPrompt;
    setInstallPrompt(null);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === "accepted") {
        setInstalled(true);
      }
    } catch {
      setInstallMessage(
        "The install prompt could not be opened. Use your browser menu to install or add this app to your home screen.",
      );
    }
  };

  const activateUpdate = () => {
    if (!waitingWorker) {
      return;
    }

    waitingWorker.postMessage({ type: "ACTIVATE_UPDATE" });
    setWaitingWorker(null);
    setUpdateMessage(
      "Update activation requested. The current page will not reload; finish any work before refreshing.",
    );
  };

  return (
    <>
      <div
        className="pwa-app-content"
        aria-hidden={online === false}
        inert={online === false}
      >
        {children}
        <aside className="pwa-controls" aria-label={`${appId} app controls`}>
          {!installed ? (
            <details className="pwa-install-help">
              <summary>Install this app</summary>
              <div className="pwa-help-content">
                {installPrompt ? (
                  <button type="button" onClick={installApp}>
                    Install app
                  </button>
                ) : null}
                <p>
                  Use your browser menu and choose Install app or Add to Home
                  Screen. On iPhone or iPad, use Share, then Add to Home Screen.
                </p>
              </div>
            </details>
          ) : null}
          {serviceWorkerMessage ? (
            <p className="pwa-status" role="status">
              {serviceWorkerMessage}
            </p>
          ) : null}
          {installMessage ? (
            <p className="pwa-status" role="status">
              {installMessage}
            </p>
          ) : null}
          {waitingWorker ? (
            <div className="pwa-update" role="status" aria-live="polite">
              <p>
                An update is ready. Apply it only when you are ready; this page
                will not reload automatically.
              </p>
              <button type="button" onClick={activateUpdate}>
                Activate update
              </button>
            </div>
          ) : null}
          {updateMessage ? (
            <p className="pwa-status" role="status">
              {updateMessage}
            </p>
          ) : null}
        </aside>
      </div>
      {online === false ? (
        <div
          ref={offlineNotice}
          className="pwa-offline-overlay"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="pwa-offline-title"
          aria-describedby="pwa-offline-message"
          tabIndex={-1}
        >
          <div className="pwa-offline-card">
            <p className="pwa-offline-eyebrow">Connection unavailable</p>
            <h1 id="pwa-offline-title">You are offline</h1>
            <p id="pwa-offline-message">
              Reconnect before continuing. Actions and information are not
              available or saved while offline.
            </p>
          </div>
        </div>
      ) : null}
    </>
  );
}
