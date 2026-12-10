import api from "../../shared/api/client";
import { uploadConversationAttachment } from "./api";

jest.mock("../../shared/api/client", () => ({
  __esModule: true,
  default: {
    post: jest.fn(),
    put: jest.fn(),
    get: jest.fn(),
    delete: jest.fn(),
  },
}));

afterEach(() => jest.clearAllMocks());

test("uploads chunks in order, then waits for a ready attachment", async () => {
  const file = new File([new Uint8Array(6)], "a.pdf", {
    type: "application/pdf",
  });
  api.post.mockResolvedValueOnce({
    data: { data: { uploadId: "u1", nextOffset: 0, chunkSizeBytes: 4 } },
  });
  api.post.mockResolvedValueOnce({ data: { data: { status: "queued" } } });
  api.put.mockResolvedValueOnce({ data: { data: { nextOffset: 4 } } });
  api.put.mockResolvedValueOnce({ data: { data: { nextOffset: 6 } } });
  api.get.mockResolvedValueOnce({
    data: { data: { status: "ready", attachmentId: "a1" } },
  });

  await expect(uploadConversationAttachment(2, file)).resolves.toEqual({
    attachmentId: "a1",
  });
  expect(api.put).toHaveBeenCalledTimes(2);
  expect(
    api.put.mock.calls.map((call) => call[2].headers["Content-Range"]),
  ).toEqual(["bytes 0-3/6", "bytes 4-5/6"]);
  expect(api.post.mock.calls[1][0]).toBe(
    "/api/v1/attachment-uploads/u1/complete",
  );
});

test("a lost chunk response advances from the server offset without resending bytes", async () => {
  const file = new File([new Uint8Array(6)], "a.pdf", {
    type: "application/pdf",
  });
  api.post.mockResolvedValueOnce({
    data: { data: { uploadId: "u2", nextOffset: 0, chunkSizeBytes: 4 } },
  });
  api.post.mockResolvedValueOnce({ data: { data: { status: "queued" } } });
  api.put.mockRejectedValueOnce(new Error("connection lost"));
  api.put.mockResolvedValueOnce({ data: { data: { nextOffset: 6 } } });
  api.get.mockResolvedValueOnce({ data: { data: { nextOffset: 4 } } });
  api.get.mockResolvedValueOnce({
    data: { data: { status: "ready", attachmentId: "a2" } },
  });

  await expect(uploadConversationAttachment(2, file)).resolves.toEqual({
    attachmentId: "a2",
  });
  expect(
    api.put.mock.calls.map((call) => call[2].headers["Content-Range"]),
  ).toEqual(["bytes 0-3/6", "bytes 4-5/6"]);
});

test("the final retry checks the server offset before giving up", async () => {
  const file = new File([new Uint8Array(4)], "a.pdf", {
    type: "application/pdf",
  });
  api.post.mockResolvedValueOnce({
    data: { data: { uploadId: "u3", nextOffset: 0, chunkSizeBytes: 4 } },
  });
  api.post.mockResolvedValueOnce({ data: { data: { status: "queued" } } });
  api.put.mockRejectedValue(new Error("response lost"));
  api.get.mockResolvedValueOnce({ data: { data: { nextOffset: 0 } } });
  api.get.mockResolvedValueOnce({ data: { data: { nextOffset: 0 } } });
  api.get.mockResolvedValueOnce({ data: { data: { nextOffset: 4 } } });
  api.get.mockResolvedValueOnce({
    data: { data: { status: "ready", attachmentId: "a3" } },
  });

  await expect(uploadConversationAttachment(2, file)).resolves.toEqual({
    attachmentId: "a3",
  });
  expect(api.put).toHaveBeenCalledTimes(3);
  expect(api.delete).not.toHaveBeenCalled();
});
