# Triển khai thông báo web và thông báo tổng

**Spec:** `docs/superpowers/specs/2026-12-14-web-push-notifications-design.md`

## Global Constraints

- Chỉ opt-in sau hành động người dùng; bảo vệ API đăng ký và tránh dữ liệu nhạy cảm trong Push.
- Nguồn đúng cho chuông và tổng chưa đọc là read receipt trong SQL Server.
- Đăng xuất hoặc tắt thông báo chặn gửi tiếp; endpoint hết hạn được dọn.

## Review Focus

- Cross-account subscription transfer, logout revocation, expired endpoint cleanup.
- Push có tab đang hiển thị, payload chỉ có tổng, một notification tag.
- Kafka retry/dedup, lỗi Push không làm mất sự kiện chat.

### Task 1: Lưu subscription và API

- Migration và model `PushSubscription`, unique endpoint, user relation.
- Authenticated API lấy public key, trạng thái, đăng ký, tắt trên thiết bị; validation endpoint/keys.
- Logout server revoke subscription của thiết bị.
- Viết test lỗi trước, chạy RED→GREEN, commit.

### Task 2: Gửi Web Push từ outbox consumer

- Dùng `web-push` và VAPID từ env. Sau `chat.message.created`, lấy tổng chưa đọc và gửi cho subscription của người nhận; loại endpoint 404/410.
- Không đẩy nội dung tin, không gửi cho người gửi, lỗi Push không chặn fanout Socket.IO.
- Viết test lỗi trước, chạy RED→GREEN, commit.

### Task 3: Service worker và UI thông báo

- Nút chuông trong layout, danh sách chưa đọc và liên kết hội thoại.
- Bật/tắt Push trong chuông, service worker chỉ hiển thị khi tab không hiển thị; tag tổng hợp.
- Logout gửi endpoint để server revoke và browser unsubscribe sau thành công.
- Viết test lỗi trước, chạy RED→GREEN, full validation/build, commit.
