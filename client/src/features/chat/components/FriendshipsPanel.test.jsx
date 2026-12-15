import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../../shared/ui/ToastProvider";
import FriendshipsPanel from "./FriendshipsPanel";
import {
  actOnFriendInvitation,
  listFriendInvitations,
  lookupFriend,
  sendFriendInvitation,
} from "../api";

jest.mock("../api", () => ({
  actOnFriendInvitation: jest.fn(),
  listFriendInvitations: jest.fn(),
  lookupFriend: jest.fn(),
  sendFriendInvitation: jest.fn(),
}));

function show(mode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <FriendshipsPanel mode={mode} userId={7} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return client;
}

beforeEach(() => {
  jest.clearAllMocks();
  lookupFriend.mockResolvedValue({
    userId: 9,
    userName: "An",
    friendCode: "AN1234",
    relationship: "none",
  });
  sendFriendInvitation.mockResolvedValue({ invitationId: 12 });
  listFriendInvitations.mockResolvedValue({
    received: [{ invitationId: 13, userName: "Bình" }],
    sent: [{ invitationId: 14, userName: "An" }],
  });
  actOnFriendInvitation.mockResolvedValue({ status: "accepted" });
});

test("finds by code and sends an invitation without editing the current code", async () => {
  show("add");
  expect(screen.queryByLabelText("Mã bạn bè mới")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Tìm bạn bằng mã"), {
    target: { value: "AN1234" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Tìm bạn" }));
  expect(await screen.findByText("An")).toBeInTheDocument();
  const sendButton = screen.getByRole("button", { name: "Gửi lời mời" });
  expect(sendButton.closest("section")).toHaveClass("flex", "justify-between");
  expect(sendButton).toHaveAttribute("title", "Gửi lời mời");
  fireEvent.click(sendButton);
  await waitFor(() =>
    expect(sendFriendInvitation).toHaveBeenCalledWith("AN1234"),
  );
});

test("accepts received invitations and cancels sent invitations", async () => {
  show("invitations");
  expect(await screen.findByText("Bình")).toBeInTheDocument();
  expect(screen.getByText("Bình").closest("li")).toHaveClass(
    "flex",
    "justify-between",
  );
  expect(screen.getByRole("button", { name: "Từ chối" })).toHaveAttribute(
    "title",
    "Từ chối",
  );
  fireEvent.click(screen.getByRole("button", { name: "Đồng ý" }));
  await waitFor(() =>
    expect(actOnFriendInvitation).toHaveBeenCalledWith(13, "accept"),
  );
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Gỡ lời mời" }),
    ).not.toBeDisabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Gỡ lời mời" }));
  await waitFor(() =>
    expect(actOnFriendInvitation).toHaveBeenCalledWith(14, "cancel"),
  );
});

test("accepts an incoming invitation directly from code search", async () => {
  lookupFriend.mockResolvedValue({
    userId: 9,
    userName: "An",
    friendCode: "AN1234",
    relationship: "received",
    invitationId: 13,
  });
  show("add");
  fireEvent.change(screen.getByLabelText("Tìm bạn bằng mã"), {
    target: { value: "AN1234" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Tìm bạn" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Đồng ý lời mời" }),
  );
  await waitFor(() =>
    expect(actOnFriendInvitation).toHaveBeenCalledWith(13, "accept"),
  );
  expect(await screen.findByText("Đã là bạn bè.")).toBeInTheDocument();
});
