const client = require("prom-client");

const register = new client.Registry();
client.collectDefaultMetrics({ register });
const sockets = new client.Gauge({
  name: "chat_socket_connections",
  help: "Current connected Socket.IO clients",
  registers: [register],
});
const socketRejected = new client.Counter({
  name: "chat_socket_events_rejected_total",
  help: "Rejected Socket.IO events",
  labelNames: ["event", "reason"],
  registers: [register],
});
const kafkaLag = new client.Gauge({
  name: "chat_kafka_consumer_lag",
  help: "Committed consumer lag in records",
  labelNames: ["topic", "partition"],
  registers: [register],
});
const dependencyReady = new client.Gauge({
  name: "chat_dependency_ready",
  help: "Dependency readiness",
  labelNames: ["dependency"],
  registers: [register],
});
const rateLimited = new client.Counter({
  name: "chat_rate_limited_total",
  help: "Rate limited requests or events",
  labelNames: ["kind"],
  registers: [register],
});
const fileStorageTimeToHeaders = new client.Histogram({
  name: "chat_file_storage_time_to_headers_seconds",
  help: "Time until File Storage Platform responds to an upload or download request",
  labelNames: ["operation", "status"],
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30],
  registers: [register],
});
const callConnectionOutcomes = new client.Counter({
  name: "chat_call_connection_outcomes_total",
  help: "WebRTC connection outcomes reported by authenticated call participants",
  labelNames: ["outcome"],
  registers: [register],
});
const callConnectionSeconds = new client.Histogram({
  name: "chat_call_connection_seconds",
  help: "Time from peer connection creation to a connected WebRTC call",
  buckets: [1, 2, 5, 10, 20, 30, 60],
  registers: [register],
});

module.exports = {
  register,
  sockets,
  socketRejected,
  kafkaLag,
  dependencyReady,
  rateLimited,
  fileStorageTimeToHeaders,
  callConnectionOutcomes,
  callConnectionSeconds,
};
