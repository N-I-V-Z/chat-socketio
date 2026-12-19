const historyService = require("./messageHistoryService");
const writeService = require("./messageWriteService");
const mutationService = require("./messageMutationService");

module.exports = {
  MESSAGE_PAGE_SIZE: historyService.MESSAGE_PAGE_SIZE,
  getAllMessageOfRoom: historyService.getAllMessageOfRoom,
  getMessagePage: historyService.getMessagePage,
  getMessagePageAfter: historyService.getMessagePageAfter,
  searchMessages: historyService.searchMessages,
  addMessage: writeService.addMessage,
  addMessageToConversation: writeService.addMessageToConversation,
  addMessageToGroup: writeService.addMessageToGroup,
  editMessage: mutationService.editMessage,
  unsendMessage: mutationService.unsendMessage,
};
