const staging = require("./attachmentStagingService");
const worker = require("./attachmentWorker");

module.exports = {
  create: staging.create,
  writeChunk: staging.writeChunk,
  complete: staging.complete,
  get: staging.get,
  list: staging.list,
  cancel: staging.cancel,
  reservedBytesFor: staging.reservedBytesFor,
  parseRange: staging.parseRange,
  CHUNK_SIZE: staging.CHUNK_SIZE,
  startWorker: worker.startWorker,
  processJob: worker.processJob,
  tick: worker.tick,
};
