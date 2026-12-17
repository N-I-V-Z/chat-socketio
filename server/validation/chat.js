const { z } = require("zod");
const { id } = require("./common");

const conversation = z.object({ conversationId: id });
const mutation = conversation.extend({ messageId: id });
const cursor = z
  .object({ beforeMessageId: id.optional(), afterMessageId: id.optional() })
  .refine((value) => !(value.beforeMessageId && value.afterMessageId));
const search = z.object({
  q: z.string().trim().min(2).max(100),
  beforeMessageId: id.optional(),
});
const text = z.string().max(4000).trim().min(1);
const uuid = z.string().regex(/^[0-9a-f-]{36}$/i);
const legacyMessage = z.strictObject({ receiverId: id, message: text });
const conversationMessage = z
  .strictObject({
    message: z.string().max(4000),
    attachmentIds: z.array(uuid).max(5).optional(),
    clientMessageId: uuid.nullish(),
    replyToMessageId: id.nullish(),
  })
  .superRefine((value, context) => {
    if (!value.message.trim() && !value.attachmentIds?.length)
      context.addIssue({
        code: "custom",
        path: ["message"],
        message: "Text or attachment required",
      });
    if (value.attachmentIds?.length && !value.clientMessageId)
      context.addIssue({
        code: "custom",
        path: ["clientMessageId"],
        message: "Client message ID required",
      });
    if (
      new Set(value.attachmentIds || []).size !==
      (value.attachmentIds || []).length
    )
      context.addIssue({
        code: "custom",
        path: ["attachmentIds"],
        message: "Duplicate attachment",
      });
  });
const edit = z.strictObject({ message: text });
const receipt = z.strictObject({ upToMessageId: id });
const notificationQuery = z.object({ beforeId: id.optional() });

module.exports = {
  conversation,
  mutation,
  cursor,
  search,
  legacyMessage,
  conversationMessage,
  edit,
  receipt,
  notificationQuery,
  otherUser: z.object({ otherUserId: id }),
};
