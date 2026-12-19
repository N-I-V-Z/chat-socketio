import { act, renderHook, waitFor } from "@testing-library/react";
import useChatUploads from "./useChatUploads";
import {
  uploadConversationAttachment,
  listConversationAttachmentUploads,
  cancelAttachmentUpload,
  discardConversationAttachment,
} from "../api";

vi.mock("../api", () => ({
  uploadConversationAttachment: vi.fn(),
  listConversationAttachmentUploads: vi.fn(),
  getAttachmentUpload: vi.fn(),
  cancelAttachmentUpload: vi.fn().mockResolvedValue(undefined),
  attachmentContentType: (file) => file.type,
  discardConversationAttachment: vi.fn().mockResolvedValue(undefined),
}));

beforeEach(() => {
  vi.clearAllMocks();
  listConversationAttachmentUploads.mockResolvedValue([]);
  cancelAttachmentUpload.mockResolvedValue(undefined);
  Object.defineProperty(globalThis, "crypto", {
    configurable: true,
    value: {
      randomUUID: vi.fn().mockReturnValueOnce("one").mockReturnValueOnce("two"),
    },
  });
});

test("runs two selected files and completes both independently", async () => {
  const finish = new Map();
  uploadConversationAttachment.mockImplementation(
    (_conversationId, file) =>
      new Promise((resolve) => {
        finish.set(file.name, resolve);
      }),
  );
  const { result } = renderHook(() =>
    useChatUploads({
      receiverId: "2",
      conversationId: 3,
      currentUserId: 1,
      toast: vi.fn(),
    }),
  );
  await waitFor(() =>
    expect(listConversationAttachmentUploads).toHaveBeenCalledWith(3),
  );
  act(() =>
    result.current.chooseFiles([
      new File(["a"], "a.png", { type: "image/png" }),
      new File(["b"], "b.png", { type: "image/png" }),
    ]),
  );
  expect(uploadConversationAttachment).toHaveBeenCalledTimes(2);
  expect(result.current.attachmentsByPeer["2"]).toHaveLength(2);
  await act(async () => finish.get("b.png")({ attachmentId: 9 }));
  expect(
    result.current.attachmentsByPeer["2"].map((item) => item.status),
  ).toEqual(["uploading", "ready"]);
  await act(async () => finish.get("a.png")({ attachmentId: 8 }));
  expect(
    result.current.attachmentsByPeer["2"].map((item) => item.attachmentId),
  ).toEqual([8, 9]);
  expect(
    result.current.attachmentsByPeer["2"].every(
      (item) => item.status === "ready",
    ),
  ).toBe(true);
});

test("does not restore a server job already represented in the local draft", async () => {
  let finishRestore;
  listConversationAttachmentUploads.mockImplementation(
    () =>
      new Promise((resolve) => {
        finishRestore = resolve;
      }),
  );
  uploadConversationAttachment.mockImplementation(
    (_conversationId, _file, _progress, onId) => {
      onId("existing");
      return new Promise(() => {});
    },
  );
  const { result } = renderHook(() =>
    useChatUploads({
      receiverId: "2",
      conversationId: 3,
      currentUserId: 1,
      toast: vi.fn(),
    }),
  );
  act(() =>
    result.current.chooseFiles([
      new File(["a"], "a.png", { type: "image/png" }),
    ]),
  );
  await act(async () =>
    finishRestore([
      {
        uploadId: "existing",
        originalName: "a.png",
        status: "ready",
        attachmentId: 8,
      },
    ]),
  );
  expect(result.current.attachmentsByPeer["2"]).toHaveLength(1);
  expect(result.current.attachmentsByPeer["2"][0].uploadId).toBe("existing");
});

test("cancels an in-flight upload before it can insert an attachment", async () => {
  let finish;
  uploadConversationAttachment.mockImplementation(
    (_id, _file, _progress, onId) => {
      onId("upload-1");
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  );
  const { result } = renderHook(() =>
    useChatUploads({
      receiverId: "2",
      conversationId: 3,
      currentUserId: 1,
      toast: vi.fn(),
    }),
  );
  act(() =>
    result.current.chooseFiles([
      new File(["a"], "a.png", { type: "image/png" }),
    ]),
  );
  act(() => result.current.removeFile("one"));
  expect(cancelAttachmentUpload).toHaveBeenCalledWith("upload-1");
  await act(async () => finish({ attachmentId: 9 }));
  expect(discardConversationAttachment).toHaveBeenCalledWith(9);
  expect(result.current.attachmentsByPeer["2"]).toHaveLength(0);
});

test("restores server jobs after mounting", async () => {
  listConversationAttachmentUploads.mockResolvedValue([
    {
      uploadId: "saved",
      originalName: "x.pdf",
      status: "ready",
      attachmentId: 7,
    },
  ]);
  const { result } = renderHook(() =>
    useChatUploads({
      receiverId: "2",
      conversationId: 3,
      currentUserId: 1,
      toast: vi.fn(),
    }),
  );
  await waitFor(() =>
    expect(result.current.attachmentsByPeer["2"]?.[0]).toMatchObject({
      uploadId: "saved",
      status: "ready",
      attachmentId: 7,
    }),
  );
});
