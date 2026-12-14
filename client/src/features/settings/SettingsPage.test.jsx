import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SettingsPage from "./SettingsPage";
import {
  disablePushNotifications,
  enablePushNotifications,
  pushStatus,
} from "../../shared/notifications/pushClient";

jest.mock("../../shared/notifications/pushClient", () => ({
  pushStatus: jest.fn(),
  enablePushNotifications: jest.fn(),
  disablePushNotifications: jest.fn(),
}));

beforeEach(() => {
  pushStatus.mockResolvedValue({
    available: true,
    enabled: false,
    subscription: null,
  });
  enablePushNotifications.mockResolvedValue({ endpoint: "device" });
  disablePushNotifications.mockResolvedValue();
});

afterEach(() => jest.clearAllMocks());

test("settings page enables and disables web push for this device", async () => {
  render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );
  expect(screen.getByRole("heading", { name: "Cài đặt" })).toBeTruthy();
  const enable = await screen.findByRole("button", {
    name: "Bật thông báo web",
  });
  fireEvent.click(enable);
  const disable = await screen.findByRole("button", {
    name: "Tắt thông báo web",
  });
  expect(enablePushNotifications).toHaveBeenCalledTimes(1);
  fireEvent.click(disable);
  await waitFor(() =>
    expect(disablePushNotifications).toHaveBeenCalledWith({
      endpoint: "device",
    }),
  );
});

test("settings page explains when push is unavailable", async () => {
  pushStatus.mockResolvedValue({
    available: false,
    enabled: false,
    subscription: null,
  });
  render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );
  expect(
    await screen.findByText("Máy chủ chưa cấu hình thông báo web."),
  ).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Bật thông báo web" }),
  ).toBeNull();
});
