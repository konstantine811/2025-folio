import { registerSW } from "virtual:pwa-register";

if ("serviceWorker" in navigator) {
  // A first install can claim the tab halfway through a tour or a contact form.
  let controlled = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!controlled) {
      controlled = true;
      return;
    }
    if (hasReloadedForServiceWorkerUpdate) return;
    hasReloadedForServiceWorkerUpdate = true;
    window.location.reload();
  });
}

let hasReloadedForServiceWorkerUpdate = false;
const updateServiceWorker:
  | ((reloadPage?: boolean) => Promise<void>)
  | undefined = registerSW({
  immediate: true,
  onNeedRefresh() {
    void updateServiceWorker?.(true);
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;

    const checkForUpdates = () => {
      void registration.update().catch((error) => {
        console.warn("Service worker update check failed:", error);
      });
    };

    checkForUpdates();
    window.setInterval(checkForUpdates, 60 * 60 * 1000);
  },
  onRegisterError(error) {
    console.warn("Service worker registration failed:", error);
  },
});
