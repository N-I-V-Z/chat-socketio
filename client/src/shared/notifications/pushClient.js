import api from "../api/client";

function ensurePushSupported() {
  if (
    typeof window === "undefined" ||
    window.isSecureContext === false ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    throw new Error(
      "Trình duyệt hoặc kết nối hiện tại không hỗ trợ thông báo web.",
    );
  }
}

function decodePublicKey(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

async function registration() {
  ensurePushSupported();
  return navigator.serviceWorker.register(
    `${process.env.PUBLIC_URL || ""}/push-sw.js`,
  );
}

export async function currentBrowserSubscription() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator))
    return null;
  const existingRegistration = await navigator.serviceWorker.getRegistration?.(
    `${process.env.PUBLIC_URL || ""}/`,
  );
  return existingRegistration?.pushManager.getSubscription() || null;
}

export async function pushStatus() {
  ensurePushSupported();
  const config = (await api.get("/api/v1/push-subscriptions/config")).data.data;
  if (!config.available)
    return { available: false, enabled: false, subscription: null };
  const current = await currentBrowserSubscription();
  if (!current) return { available: true, enabled: false, subscription: null };
  const response = await api.post("/api/v1/push-subscriptions/current", {
    endpoint: current.endpoint,
  });
  return {
    enabled: Boolean(response.data.data.enabled),
    subscription: current,
    available: true,
  };
}

export async function enablePushNotifications() {
  ensurePushSupported();
  const permission =
    Notification.permission === "granted"
      ? "granted"
      : await Notification.requestPermission();
  if (permission !== "granted")
    throw new Error("Bạn chưa cấp quyền thông báo cho trình duyệt.");
  const worker = await registration();
  const config = (await api.get("/api/v1/push-subscriptions/config")).data.data;
  if (!config.available || !config.publicKey)
    throw new Error("Máy chủ chưa cấu hình thông báo web.");
  const existing = await worker.pushManager.getSubscription();
  const subscription =
    existing ||
    (await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodePublicKey(config.publicKey),
    }));
  try {
    await api.post("/api/v1/push-subscriptions", subscription.toJSON());
  } catch (error) {
    if (!existing) await subscription.unsubscribe();
    throw error;
  }
  return subscription;
}

export async function disablePushNotifications(subscription) {
  const current = subscription || (await currentBrowserSubscription());
  if (!current) return;
  await api.delete("/api/v1/push-subscriptions", {
    data: { endpoint: current.endpoint },
  });
  await current.unsubscribe();
}

export async function pushEndpointForLogout() {
  try {
    return (await currentBrowserSubscription())?.endpoint || null;
  } catch {
    return null;
  }
}

export async function unsubscribeAfterLogout() {
  try {
    await (await currentBrowserSubscription())?.unsubscribe();
  } catch {
    /* The server has already revoked this device. */
  }
}
