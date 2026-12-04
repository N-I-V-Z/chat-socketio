import { act, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import api from "../api/client";
import Avatar from "./Avatar";

test("matching avatar instances share one download and use the file ID as cache version", async () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => "blob:avatar");
  URL.revokeObjectURL = jest.fn();
  const get = jest
    .spyOn(api, "get")
    .mockResolvedValue({ data: new Blob(["image"], { type: "image/png" }) });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const user = {
    userId: 7,
    userName: "Member",
    avatarFileId: "file-version-1",
  };

  try {
    const view = render(
      <QueryClientProvider client={queryClient}>
        <Avatar user={user} />
        <Avatar user={user} />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(view.container.querySelectorAll("img")).toHaveLength(2),
    );
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith("/api/v1/users/7/avatar", {
      params: { v: "file-version-1-thumbnail-v1" },
      responseType: "blob",
    });
    view.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  } finally {
    get.mockRestore();
    queryClient.clear();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});

test("offscreen avatars wait until they approach the viewport", async () => {
  const originalObserver = global.IntersectionObserver;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  let onIntersect;
  global.IntersectionObserver = jest.fn((callback) => {
    onIntersect = callback;
    return { observe: jest.fn(), disconnect: jest.fn() };
  });
  URL.createObjectURL = jest.fn(() => "blob:avatar");
  URL.revokeObjectURL = jest.fn();
  const get = jest
    .spyOn(api, "get")
    .mockResolvedValue({ data: new Blob(["image"], { type: "image/png" }) });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  try {
    const view = render(
      <QueryClientProvider client={queryClient}>
        <Avatar
          user={{
            userId: 8,
            userName: "Friend",
            avatarFileId: "file-version-2",
          }}
        />
      </QueryClientProvider>,
    );
    expect(get).not.toHaveBeenCalled();
    act(() => onIntersect([{ isIntersecting: true }]));
    await waitFor(() =>
      expect(view.container.querySelector("img")).not.toBeNull(),
    );
    expect(get).toHaveBeenCalledTimes(1);
    view.unmount();
  } finally {
    get.mockRestore();
    queryClient.clear();
    global.IntersectionObserver = originalObserver;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});
