import api from "../api/client";
import {
  enablePushNotifications,
  disablePushNotifications,
  pushStatus,
} from "./pushClient";

jest.mock("../api/client", () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), delete: jest.fn() },
}));

const subscription = {
  endpoint: "https://fcm.googleapis.com/fcm/send/device",
  toJSON: () => ({
    endpoint: "https://fcm.googleapis.com/fcm/send/device",
    keys: { p256dh: "key", auth: "secret" },
  }),
  unsubscribe: jest.fn(async () => true),
};

beforeEach(() => {
  const registration = {
    pushManager: {
      getSubscription: jest.fn(async () => null),
      subscribe: jest.fn(async () => subscription),
    },
  };
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      register: jest.fn(async () => registration),
      ready: Promise.resolve(registration),
    },
  });
  Object.defineProperty(window, "PushManager", {
    configurable: true,
    value: function PushManager() {},
  });
  Object.defineProperty(window, "Notification", {
    configurable: true,
    value: {
      permission: "default",
      requestPermission: jest.fn(async () => "granted"),
    },
  });
  api.get.mockResolvedValue({
    data: {
      data: {
        available: true,
        publicKey:
          "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      },
    },
  });
  api.post.mockResolvedValue({ data: { data: { enabled: true } } });
  api.delete.mockResolvedValue({ data: { data: { enabled: false } } });
});

afterEach(() => {
  jest.clearAllMocks();
});

test("enable is opt-in and registers the browser subscription with the server", async () => {
  await enablePushNotifications();
  expect(Notification.requestPermission).toHaveBeenCalledTimes(1);
  expect(api.post).toHaveBeenCalledWith(
    "/api/v1/push-subscriptions",
    subscription.toJSON(),
  );
});

test("permission request starts in the click's user activation", async () => {
  const pending = enablePushNotifications();
  expect(Notification.requestPermission).toHaveBeenCalledTimes(1);
  await pending;
});

test("disable revokes the server endpoint before unsubscribing locally", async () => {
  await disablePushNotifications(subscription);
  expect(api.delete).toHaveBeenCalledWith("/api/v1/push-subscriptions", {
    data: { endpoint: subscription.endpoint },
  });
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
});

test("status reports unsupported browsers instead of offering permission", async () => {
  delete navigator.serviceWorker;
  await expect(pushStatus()).rejects.toThrow(/không hỗ trợ/);
});

test("status sends the endpoint in a protected request body", async () => {
  const registration = await navigator.serviceWorker.register();
  registration.pushManager.getSubscription.mockResolvedValue(subscription);
  navigator.serviceWorker.getRegistration = jest.fn(async () => registration);
  api.post.mockResolvedValue({ data: { data: { enabled: true } } });
  await pushStatus();
  expect(api.post).toHaveBeenCalledWith("/api/v1/push-subscriptions/current", {
    endpoint: subscription.endpoint,
  });
});

test("status reports missing server configuration before offering opt-in", async () => {
  api.get.mockResolvedValue({
    data: { data: { available: false, publicKey: null } },
  });
  await expect(pushStatus()).resolves.toMatchObject({
    available: false,
    enabled: false,
  });
});
