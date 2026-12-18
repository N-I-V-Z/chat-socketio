import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../../shared/ui/ToastProvider";
import FriendshipsPanel from "./FriendshipsPanel";
import {
  blockUser,
  actOnFriendInvitation,
  listFriendInvitations,
  lookupFriend,
  removeFriendship,
  sendFriendInvitation,
} from "../api";

jest.mock("../../../shared/ui/Dialog", () => ({
  __esModule: true,
  default: ({ open, title, description, footer }) =>
    open ? (
      <section role="dialog" aria-label={title}>
        <p>{description}</p>
        {footer}
      </section>
    ) : null,
}));

jest.mock("../api", () => ({
  blockUser: jest.fn(),
  actOnFriendInvitation: jest.fn(),
  listFriendInvitations: jest.fn(),
  lookupFriend: jest.fn(),
  removeFriendship: jest.fn(),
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
    friends: [{ invitationId: 15, userId: 11, userName: "Chi" }],
  });
  actOnFriendInvitation.mockResolvedValue({ status: "accepted" });
  removeFriendship.mockResolvedValue({ friendshipId: 15, otherUserId: 11 });
  blockUser.mockResolvedValue({ blockedUserId: 11 });
});

test("blocking a friend requires confirmation and removes the contact", async () => {
  let friends = [{ invitationId: 15, userId: 11, userName: "Chi" }];
  listFriendInvitations.mockImplementation(async () => ({
    received: [],
    sent: [],
    friends,
  }));
  blockUser.mockImplementation(async () => {
    friends = [];
    return { blockedUserId: 11 };
  });
  show("invitations");
  fireEvent.click(await screen.findByRole("button", { name: "Chặn Chi" }));
  expect(blockUser).not.toHaveBeenCalled();
  expect(
    screen.getByRole("dialog", { name: "Chặn người dùng" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận chặn" }));
  await waitFor(() => expect(blockUser).toHaveBeenCalledWith(11));
  expect(
    await screen.findByRole("heading", { name: "Bạn bè (0)" }),
  ).toBeInTheDocument();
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

test("shows friends and requires confirmation before unfriending", async () => {
  let friends = [{ invitationId: 15, userId: 11, userName: "Chi" }];
  listFriendInvitations.mockImplementation(async () => ({
    received: [],
    sent: [],
    friends,
  }));
  removeFriendship.mockImplementation(async () => {
    friends = [];
    return { friendshipId: 15, otherUserId: 11 };
  });
  show("invitations");
  expect(
    await screen.findByRole("heading", { name: "Bạn bè (1)" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Hủy kết bạn với Chi" }));
  expect(removeFriendship).not.toHaveBeenCalled();
  expect(
    screen.getByRole("dialog", { name: "Hủy kết bạn" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Hủy kết bạn" }));
  await waitFor(() => expect(removeFriendship).toHaveBeenCalledWith(15));
  expect(
    await screen.findByRole("heading", { name: "Bạn bè (0)" }),
  ).toBeInTheDocument();
});
