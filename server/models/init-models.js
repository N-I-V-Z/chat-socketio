var DataTypes = require("sequelize").DataTypes;
var _Message = require("./Message");
var _Users = require("./Users");
var _Conversation = require("./Conversation");
var _ConversationParticipant = require("./ConversationParticipant");
var _RefreshToken = require("./RefreshToken");
var _AuditLog = require("./AuditLog");
var _MessageReadReceipt = require("./MessageReadReceipt");
var _OutboxEvent = require("./OutboxEvent");
var _MessageAttachment = require("./MessageAttachment");
var _AttachmentUpload = require("./AttachmentUpload");
var _PushSubscription = require("./PushSubscription");
var _Friendship = require("./Friendship");
var _Notification = require("./Notification");
var _UserBlock = require("./UserBlock");
var _ConversationPreference = require("./ConversationPreference");

function initModels(sequelize) {
  var Message = _Message(sequelize, DataTypes);
  var Users = _Users(sequelize, DataTypes);
  var Conversation = _Conversation(sequelize, DataTypes);
  var ConversationParticipant = _ConversationParticipant(sequelize, DataTypes);
  var RefreshToken = _RefreshToken(sequelize, DataTypes);
  var AuditLog = _AuditLog(sequelize, DataTypes);
  var MessageReadReceipt = _MessageReadReceipt(sequelize, DataTypes);
  var OutboxEvent = _OutboxEvent(sequelize, DataTypes);
  var MessageAttachment = _MessageAttachment(sequelize, DataTypes);
  var AttachmentUpload = _AttachmentUpload(sequelize, DataTypes);
  var PushSubscription = _PushSubscription(sequelize, DataTypes);
  var Friendship = _Friendship(sequelize, DataTypes);
  var Notification = _Notification(sequelize, DataTypes);
  var UserBlock = _UserBlock(sequelize, DataTypes);
  var ConversationPreference = _ConversationPreference(sequelize, DataTypes);
  PushSubscription.belongsTo(Users, { as: "User", foreignKey: "userId" });
  Users.hasMany(PushSubscription, {
    as: "PushSubscriptions",
    foreignKey: "userId",
  });
  Message.hasMany(MessageAttachment, {
    as: "Attachments",
    foreignKey: "MessageId",
  });
  MessageAttachment.belongsTo(Message, {
    as: "Message",
    foreignKey: "MessageId",
  });

  Message.belongsTo(Conversation, {
    as: "Conversation",
    foreignKey: "ConversationId",
  });
  Conversation.hasMany(Message, {
    as: "Messages",
    foreignKey: "ConversationId",
  });
  Message.belongsTo(Users, { as: "Sender", foreignKey: "SenderId" });
  Users.hasMany(Message, { as: "Sender_Messages", foreignKey: "SenderId" });
  Conversation.belongsToMany(Users, {
    as: "Participants",
    through: ConversationParticipant,
    foreignKey: "conversationId",
    otherKey: "userId",
  });
  Users.belongsToMany(Conversation, {
    as: "Conversations",
    through: ConversationParticipant,
    foreignKey: "userId",
    otherKey: "conversationId",
  });
  RefreshToken.belongsTo(Users, { as: "User", foreignKey: "userId" });
  Users.hasMany(RefreshToken, { as: "RefreshTokens", foreignKey: "userId" });
  Message.hasMany(MessageReadReceipt, {
    as: "ReadReceipts",
    foreignKey: "MessageId",
  });
  MessageReadReceipt.belongsTo(Message, {
    as: "Message",
    foreignKey: "MessageId",
  });
  Users.hasMany(MessageReadReceipt, {
    as: "MessageReadReceipts",
    foreignKey: "UserId",
  });
  MessageReadReceipt.belongsTo(Users, {
    as: "User",
    foreignKey: "UserId",
  });

  return {
    Message,
    Users,
    Conversation,
    ConversationParticipant,
    RefreshToken,
    AuditLog,
    MessageReadReceipt,
    OutboxEvent,
    MessageAttachment,
    AttachmentUpload,
    PushSubscription,
    Friendship,
    Notification,
    UserBlock,
    ConversationPreference,
  };
}
module.exports = initModels;
module.exports.initModels = initModels;
module.exports.default = initModels;
