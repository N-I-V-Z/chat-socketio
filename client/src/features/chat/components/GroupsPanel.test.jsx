import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../../../shared/ui/ToastProvider";
import GroupsPanel from "./GroupsPanel";
import {
  createGroup,
  listGroupInvitations,
  listGroups,
  respondToGroupInvitation,
} from "../api";

vi.mock("../api", () => ({
  cancelGroupInvitation: vi.fn(),
  createGroup: vi.fn(),
  listGroupInvitations: vi.fn(),
  listGroups: vi.fn(),
  respondToGroupInvitation: vi.fn(),
}));

function show(props = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <GroupsPanel
          userId={7}
          userList={[{ userId: 9, userName: "An" }]}
          selectedGroupId={null}
          unreadCountByGroup={new Map()}
          onSelectGroup={vi.fn()}
          {...props}
        />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  listGroups.mockResolvedValue([]);
  listGroupInvitations.mockResolvedValue([]);
});

test("group creation requires a friend and opens the created group", async () => {
  const onSelectGroup = vi.fn();
  createGroup.mockResolvedValue({ groupId: 12 });
  show({ onSelectGroup });
  fireEvent.click(screen.getByRole("button", { name: "Tạo nhóm mới" }));
  fireEvent.change(screen.getByLabelText("Tên nhóm"), {
    target: { value: "Design team" },
  });
  const submit = screen.getByRole("button", { name: "Tạo và gửi lời mời" });
  expect(submit).toBeDisabled();
  fireEvent.click(screen.getByLabelText("An"));
  fireEvent.click(submit);
  await waitFor(() => expect(createGroup).toHaveBeenCalled());
  expect(createGroup.mock.calls[0][0]).toEqual({
    name: "Design team",
    inviteeIds: [9],
  });
  await waitFor(() => expect(onSelectGroup).toHaveBeenCalledWith(12));
});

test("incoming group invitations can be accepted", async () => {
  listGroupInvitations.mockResolvedValue([
    {
      invitationId: 31,
      inviterId: 9,
      inviteeId: 7,
      Group: { name: "Design team" },
      Inviter: { userName: "An" },
    },
  ]);
  respondToGroupInvitation.mockResolvedValue({ groupId: 12 });
  show();
  fireEvent.click(screen.getByRole("button", { name: /Lời mời/ }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Chấp nhận lời mời nhóm" }),
  );
  await waitFor(() =>
    expect(respondToGroupInvitation).toHaveBeenCalledWith(31, "accept"),
  );
});
