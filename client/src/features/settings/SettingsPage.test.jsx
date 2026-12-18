import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MemoryRouter } from "react-router-dom";
import SettingsPage from "./SettingsPage";
import {
  getFriendCode,
  updateFriendCode,
  listBlockedUsers,
  unblockUser,
} from "../chat/api";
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
jest.mock("../chat/api", () => ({
  getFriendCode: jest.fn(),
  updateFriendCode: jest.fn(),
  listBlockedUsers: jest.fn(),
  unblockUser: jest.fn(),
}));

beforeEach(() => {
  pushStatus.mockResolvedValue({
    available: true,
    enabled: false,
    subscription: null,
  });
  enablePushNotifications.mockResolvedValue({ endpoint: "device" });
  disablePushNotifications.mockResolvedValue();
  getFriendCode.mockResolvedValue("MYCODE123");
  updateFriendCode.mockResolvedValue("NEWCODE123");
  listBlockedUsers.mockResolvedValue([{ userId: 9, userName: "An" }]);
  unblockUser.mockResolvedValue({ blockedUserId: 9 });
});

test("settings lists blocked users and unblocking does not recreate a contact", async () => {
  render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );
  expect(await screen.findByText("An")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Bỏ chặn An" }));
  await waitFor(() => expect(unblockUser).toHaveBeenCalledWith(9));
  await waitFor(() => expect(screen.queryByText("An")).not.toBeInTheDocument());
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

test("settings page shows and changes the friend code", async () => {
  render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );
  expect(await screen.findByText("MYCODE123")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Mã bạn bè mới"), {
    target: { value: "NEWCODE123" },
  });
  const saveButton = screen.getByRole("button", { name: "Lưu mã mới" });
  expect(saveButton).toHaveAttribute("title", "Lưu mã mới");
  expect(saveButton.querySelector("svg")).toBeTruthy();
  fireEvent.click(saveButton);
  await waitFor(() =>
    expect(updateFriendCode).toHaveBeenCalledWith("NEWCODE123"),
  );
  expect(await screen.findByText("Đã cập nhật mã bạn bè.")).toBeTruthy();
  expect(screen.getByText("NEWCODE123")).toBeTruthy();
});

test("duplicate friend code keeps the current code visible", async () => {
  updateFriendCode.mockRejectedValue({
    response: { data: { error: { code: "FRIEND_CODE_TAKEN" } } },
  });
  render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );
  expect(await screen.findByText("MYCODE123")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Mã bạn bè mới"), {
    target: { value: "TAKENCODE" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Lưu mã mới" }));
  expect(await screen.findByText("Mã này đã được sử dụng.")).toBeTruthy();
  expect(screen.getByText("MYCODE123")).toBeTruthy();
});
