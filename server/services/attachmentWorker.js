const facade = require("./attachmentUploadService");

module.exports = {
  startWorker: facade.startWorker,
  processJob: facade.processJob,
  tick: facade.tick,
};
