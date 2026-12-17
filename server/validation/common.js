const { z } = require("zod");
const httpError = require("../utils/httpError");

function positiveId(value, code = "INVALID_ID") {
  if (
    (typeof value !== "string" && typeof value !== "number") ||
    (typeof value === "string" && !/^[1-9]\d*$/.test(value)) ||
    !Number.isSafeInteger(Number(value)) ||
    Number(value) < 1
  ) {
    throw httpError(400, code, "A valid positive ID is required");
  }
  return Number(value);
}

const id = z
  .union([z.string(), z.number()])
  .refine((value) => {
    try {
      positiveId(value);
      return true;
    } catch {
      return false;
    }
  })
  .transform(Number);

module.exports = { positiveId, id };
