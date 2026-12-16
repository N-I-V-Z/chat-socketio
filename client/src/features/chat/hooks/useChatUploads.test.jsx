import { act, renderHook, waitFor } from "@testing-library/react";
import useChatUploads from "./useChatUploads";
import {
  uploadConversationAttachment,
  listConversationAttachmentUploads,
  cancelAttachmentUpload,
} from "../api";

jest.mock("../api", () => ({
  uploadConversationAttachment: jest.fn(),
  listConversationAttachmentUploads: jest.fn(),
  getAttachmentUpload: jest.fn(),
  cancelAttachmentUpload: jest.fn().mockResolvedValue(undefined),
  attachmentContentType: (file) => file.type,
  discardConversationAttachment: jest.fn().mockResolvedValue(undefined),
}));

beforeEach(() => {
  jest.clearAllMocks();
  listConversationAttachmentUploads.mockResolvedValue([]);
  cancelAttachmentUpload.mockResolvedValue(undefined);
  global.crypto = {
    randomUUID: jest.fn().mockReturnValueOnce("one").mockReturnValueOnce("two"),
  };
});

test("runs two selected files and does not restore duplicates", async () => {
  let finish;
  uploadConversationAttachment.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const { result } = renderHook(() =>
    useChatUploads({
      receiverId: "2",
      conversationId: 3,
      currentUserId: 1,
      toast: jest.fn(),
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
  await act(async () => finish({ attachmentId: 9 }));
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
      toast: jest.fn(),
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
      toast: jest.fn(),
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
