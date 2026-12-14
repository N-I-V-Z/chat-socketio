import { relativeTime } from "./relativeTime";

test("formats a notification time in Vietnamese relative to now", () => {
  const now = Date.parse("2026-12-14T10:00:00Z");
  expect(relativeTime(now - 30_000, now)).toBe("Vừa xong");
  expect(relativeTime(now - 60_000, now)).toBe("1 phút trước");
  expect(relativeTime(now - 2 * 60 * 60_000, now)).toBe("2 giờ trước");
  expect(relativeTime(now - 3 * 24 * 60 * 60_000, now)).toBe("3 ngày trước");
});
