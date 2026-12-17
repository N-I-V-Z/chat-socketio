import { useCallback, useEffect, useRef, useState } from "react";
import {
  uploadConversationAttachment,
  listConversationAttachmentUploads,
  getAttachmentUpload,
  cancelAttachmentUpload,
  attachmentContentType,
  discardConversationAttachment,
} from "../api";

const useChatUploads = ({
  receiverId,
  conversationId,
  currentUserId,
  queryClient,
  toast,
}) => {
  const draftKey = String(receiverId);
  const hasValidConversationId = conversationId !== null;
  const hasValidUserId =
    Number.isSafeInteger(currentUserId) && currentUserId > 0;
  const [attachmentsByPeer, setAttachmentsByPeer] = useState({});
  const removedUploadIdsRef = useRef(new Set());
  const uploadQueueRef = useRef({ active: 0, pending: [] });
  useEffect(() => {
    if (!hasValidConversationId || !hasValidUserId) return;
    let stopped = false;
    const restore = async () => {
      try {
        const sessions =
          await listConversationAttachmentUploads(conversationId);
        if (stopped || !Array.isArray(sessions)) return;
        setAttachmentsByPeer((current) => {
          const existing = current[draftKey] || [];
          const known = new Set(existing.map((entry) => entry.uploadId));
          const restored = sessions
            .filter((session) => !known.has(session.uploadId))
            .map((session) => ({
              localId: session.uploadId,
              uploadId: session.uploadId,
              file: { name: session.originalName },
              attachmentId: session.attachmentId,
              uncertain: session.status === "uncertain",
              status:
                session.status === "ready"
                  ? "ready"
                  : ["failed", "uncertain", "receiving"].includes(
                        session.status,
                      )
                    ? "error"
                    : "uploading",
              needsFile: ["failed", "uncertain", "receiving"].includes(
                session.status,
              ),
              progress: 100,
            }));
          return restored.length
            ? { ...current, [draftKey]: [...existing, ...restored] }
            : current;
        });
      } catch {
        /* Retain the local draft if restoration is unavailable. */
      }
    };
    void restore();
    return () => {
      stopped = true;
    };
  }, [conversationId, draftKey, hasValidConversationId, hasValidUserId]);
  useEffect(() => {
    if (!hasValidConversationId) return;
    const poll = async () => {
      const active = (attachmentsByPeer[draftKey] || []).filter(
        (item) =>
          item.uploadId && item.status === "uploading" && item.progress >= 100,
      );
      for (const item of active) {
        try {
          const session = await getAttachmentUpload(item.uploadId);
          if (
            !["ready", "failed", "uncertain", "canceled"].includes(
              session.status,
            )
          )
            continue;
          setAttachmentsByPeer((current) => ({
            ...current,
            [draftKey]: (current[draftKey] || []).map((entry) =>
              entry.localId === item.localId
                ? {
                    ...entry,
                    status: session.status === "ready" ? "ready" : "error",
                    attachmentId: session.attachmentId,
                    uncertain: session.status === "uncertain",
                  }
                : entry,
            ),
          }));
        } catch {
          /* The next poll can recover a temporary network error. */
        }
      }
    };
    const timer = setInterval(() => {
      void poll();
    }, 2500);
    return () => clearInterval(timer);
  }, [attachmentsByPeer, conversationId, draftKey, hasValidConversationId]);
  const uploadSelectedFile = useCallback(
    async (key, targetConversationId, item) => {
      if (removedUploadIdsRef.current.delete(item.localId)) return;
      try {
        const attachment = await uploadConversationAttachment(
          targetConversationId,
          item.file,
          (event) => {
            const progress = event.total
              ? Math.round((event.loaded / event.total) * 100)
              : 0;
            setAttachmentsByPeer((current) => ({
              ...current,
              [key]: (current[key] || []).map((entry) =>
                entry.localId === item.localId ? { ...entry, progress } : entry,
              ),
            }));
          },
          (uploadId) => {
            if (removedUploadIdsRef.current.has(item.localId)) {
              void cancelAttachmentUpload(uploadId).catch(() => {});
              return;
            }
            setAttachmentsByPeer((current) => ({
              ...current,
              [key]: (current[key] || []).map((entry) =>
                entry.localId === item.localId ? { ...entry, uploadId } : entry,
              ),
            }));
          },
          () => !removedUploadIdsRef.current.has(item.localId),
        );
        if (removedUploadIdsRef.current.delete(item.localId)) {
          try {
            await discardConversationAttachment(attachment.attachmentId);
          } catch {
            toast("Không thể dọn file đã bỏ. Vui lòng thử lại sau.", "error");
          }
          return;
        }
        setAttachmentsByPeer((current) => ({
          ...current,
          [key]: (current[key] || []).map((entry) =>
            entry.localId === item.localId
              ? {
                  ...entry,
                  status: "ready",
                  attachmentId: attachment.attachmentId,
                  progress: 100,
                }
              : entry,
          ),
        }));
      } catch (error) {
        if (removedUploadIdsRef.current.delete(item.localId)) return;
        const uncertain = error.code === "UPLOAD_RESULT_UNKNOWN";
        setAttachmentsByPeer((current) => ({
          ...current,
          [key]: (current[key] || []).map((entry) =>
            entry.localId === item.localId
              ? { ...entry, status: "error", uncertain }
              : entry,
          ),
        }));
        toast(
          uncertain
            ? "Chưa rõ kết quả lưu file. Vui lòng kiểm tra trước khi tải lại."
            : "Không thể upload file. Vui lòng thử lại.",
          "error",
        );
      }
    },
    [toast],
  );

  const enqueueUpload = useCallback(
    (key, targetConversationId, item) => {
      const queue = uploadQueueRef.current;
      queue.pending.push({ key, targetConversationId, item });
      const startNext = () => {
        while (queue.active < 2 && queue.pending.length) {
          const next = queue.pending.shift();
          queue.active += 1;
          const release = () => {
            queue.active -= 1;
            startNext();
          };
          void uploadSelectedFile(
            next.key,
            next.targetConversationId,
            next.item,
          ).then(release, release);
        }
      };
      startNext();
    },
    [uploadSelectedFile],
  );

  const chooseFiles = useCallback(
    (fileList) => {
      if (!hasValidConversationId || !fileList) return;
      const key = draftKey;
      const allowed = new Set([
        "image/png",
        "image/jpeg",
        "image/webp",
        "application/pdf",
        "video/mp4",
        "application/zip",
      ]);
      const selected = Array.from(fileList).filter((file) => {
        if (
          !allowed.has(attachmentContentType(file)) ||
          file.size < 1 ||
          file.size > 512 * 1024 * 1024
        ) {
          toast(
            "File phải thuộc định dạng hỗ trợ và không quá 512 MiB.",
            "error",
          );
          return false;
        }
        return true;
      });
      const available = Math.max(0, 5 - (attachmentsByPeer[key]?.length || 0));
      if (selected.length > available)
        toast("Mỗi tin nhắn được đính kèm tối đa 5 file.", "error");
      const items = selected.slice(0, available).map((file) => ({
        localId: crypto.randomUUID(),
        file,
        status: "uploading",
        progress: 0,
      }));
      setAttachmentsByPeer((current) => ({
        ...current,
        [key]: [...(current[key] || []), ...items],
      }));
      items.forEach((item) => enqueueUpload(key, conversationId, item));
    },
    [
      attachmentsByPeer,
      conversationId,
      draftKey,
      hasValidConversationId,
      toast,
      enqueueUpload,
    ],
  );

  const removeFile = useCallback(
    (localId) => {
      const item = (attachmentsByPeer[draftKey] || []).find(
        (entry) => entry.localId === localId,
      );
      if (item?.attachmentId)
        void discardConversationAttachment(item.attachmentId).catch(() =>
          toast("Không thể dọn file đã bỏ. Vui lòng thử lại sau.", "error"),
        );
      else if (item?.status === "uploading") {
        removedUploadIdsRef.current.add(localId);
        if (item.uploadId)
          void cancelAttachmentUpload(item.uploadId).catch(() => {});
      } else if (item?.uploadId)
        void cancelAttachmentUpload(item.uploadId).catch(() => {});
      setAttachmentsByPeer((current) => ({
        ...current,
        [draftKey]: (current[draftKey] || []).filter(
          (item) => item.localId !== localId,
        ),
      }));
    },
    [attachmentsByPeer, draftKey, toast],
  );

  const retryFile = useCallback(
    (localId) => {
      const item = (attachmentsByPeer[draftKey] || []).find(
        (entry) => entry.localId === localId,
      );
      if (!item || !hasValidConversationId) return;
      if (item.uncertain) {
        toast(
          "Kết quả lưu file chưa rõ. Vui lòng kiểm tra trước khi tải lại.",
          "error",
        );
        return;
      }
      if (!(item.file instanceof File)) {
        toast("Vui lòng chọn lại file để tải lên.", "error");
        return;
      }
      if (item.uploadId)
        void cancelAttachmentUpload(item.uploadId).catch(() => {});
      setAttachmentsByPeer((current) => ({
        ...current,
        [draftKey]: (current[draftKey] || []).map((entry) =>
          entry.localId === localId
            ? { ...entry, status: "uploading", progress: 0 }
            : entry,
        ),
      }));
      enqueueUpload(draftKey, conversationId, item);
    },
    [
      attachmentsByPeer,
      conversationId,
      draftKey,
      hasValidConversationId,
      enqueueUpload,
      toast,
    ],
  );

  return {
    attachmentsByPeer,
    setAttachmentsByPeer,
    chooseFiles,
    removeFile,
    retryFile,
  };
};

export default useChatUploads;
