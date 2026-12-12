# Trả lời, chỉnh sửa và gỡ tin nhắn

## Phạm vi

Hội thoại 1:1 hiện tại. Người tham gia có thể trả lời một tin còn tồn tại trong cùng hội thoại. Tác giả có thể sửa phần chữ của tin không có file và gỡ mọi tin của mình bất kỳ lúc nào. Gỡ áp dụng cho cả hai phía: giữ vị trí tin như một dấu mốc “Tin nhắn đã được gỡ”, xóa nội dung chữ, ẩn file, chặn ticket cũ và loại tin khỏi tìm kiếm. Không có khôi phục.

## Hợp đồng dữ liệu và API

- `Message` thêm `replyToMessageId` (nullable), `editedAt`, `deletedAt` (nullable) và `revision` (mặc định 0). Không lưu lại chữ đã gỡ trong bảng tin hay audit log.
- `POST /api/v1/conversations/:id/messages` nhận thêm `replyToMessageId` tùy chọn; trả `400` nếu ID sai, `404` nếu tin trả lời không thuộc hội thoại hoặc đã gỡ.
- `PATCH /api/v1/conversations/:id/messages/:messageId` nhận `{message}` dài 1–4000 ký tự sau trim. Chỉ tác giả được sửa tin không có file, chưa gỡ; một bản sửa tăng `revision`, đặt `editedAt`.
- `DELETE /api/v1/conversations/:id/messages/:messageId` chỉ tác giả được gỡ; lặp lại trả trạng thái hiện tại. Gỡ đặt `deletedAt`, xóa `MessageText`, tăng `revision`, đánh dấu file đính kèm `revoked` trong cùng transaction.
- Mọi thao tác kiểm tra thành viên. Lịch sử và sự kiện socket trả `replyTo` gồm ID, người gửi, trích đoạn mới nhất hoặc tombstone; không trả file của tin đã gỡ. Tin đã gỡ không xuất hiện trong tìm kiếm.

## Đồng bộ và an toàn

- Sửa/gỡ ghi outbox trong transaction. Kafka chỉ chở ID, consumer lấy trạng thái hiện tại và phát `messageChanged` cho hai tài khoản; client áp dụng theo `revision`, không tạo cache hội thoại mới sau logout.
- Khi trang lịch sử lấy từ Redis, các trường có thể sửa/gỡ phải được làm mới từ SQL trước khi trả về. Sau gỡ, ticket cấp trước đó cũng phải bị từ chối. File đã gỡ được purge nền khi có cleanup key; việc thiếu key hoặc storage lỗi không trì hoãn việc thu hồi truy cập qua chat.
- UI có thao tác Trả lời, Sửa, Gỡ; chỉnh sửa/gỡ lỗi không làm thay đổi tin đang hiển thị. Trả lời hiện trích đoạn và có thể hủy trước khi gửi. Mỗi thao tác gỡ cần xác nhận trong UI.
