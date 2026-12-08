# Thiết kế upload file bất đồng bộ

## Vấn đề

`PUT /api/v1/conversations/:conversationId/attachments` hiện chỉ trả lời sau khi đã nhận toàn bộ body, xử lý MP4 bằng FFmpeg, gửi file sang File Storage Platform và tạo `MessageAttachment`. Một file lớn có thể giữ request ở trạng thái pending rất lâu. Lỗi production ngày 2026-12-08 cho thấy proxy trả `502` không có CORS header và Node ghi `ECONNRESET` khi đang nhận body; lỗi này phải được điều tra và xử lý ở đường browser → ingress → Node trước. Trả `202` sau khi nhận đủ body không cứu được request bị ngắt giữa lúc nhận body.

## Mục tiêu

- Sau khi Node nhận và ghi **đủ** file vào vùng tạm, trả `202` cùng `uploadId` trong vài giây; FFmpeg, File Storage Platform và tạo attachment chạy sau đó.
- Người dùng thấy các trạng thái `uploading` (browser → server), `processing` (server → storage), `ready` và `failed`, có thể rời hội thoại rồi quay lại xem tiến độ.
- Chỉ attachment `ready` mới được gắn vào tin nhắn. Giữ giới hạn 512 MiB/file, tối đa năm file/tin, quyền thành viên hội thoại và server-to-server với File Storage Platform.
- Trạng thái công việc và file tạm sống qua restart; công việc không mất âm thầm hoặc tạo attachment trùng.

## Hợp đồng và hành vi

- `PUT /api/v1/conversations/:conversationId/attachments` vẫn nhận raw body và `X-File-Name`; sau khi ghi đủ file, trả `202 { uploadId, status: "queued" }`. Body hỏng, quá lớn hoặc bị ngắt không tạo job.
- `GET /api/v1/attachment-uploads/:uploadId` kiểm tra người tạo và thành viên hội thoại, trả `{ uploadId, status, attachment?, errorCode? }`. Chỉ trả attachment khi `ready`. Trạng thái cuối `failed` giữ mã lỗi an toàn, không lộ chi tiết storage.
- `DELETE /api/v1/attachment-uploads/:uploadId` yêu cầu hủy; worker đang gửi lên storage phải dọn file upstream nếu đã có ID. Hủy một file chưa được gắn tin không ảnh hưởng file khác.
- Worker dùng SQL Server làm nguồn trạng thái bền vững, giới hạn hai job xử lý đồng thời và lease để phục hồi sau restart. File tạm đặt trên volume bền vững, **không** xóa trước khi job ở trạng thái cuối. Nếu có nhiều server/worker, volume phải được chia sẻ hoặc chuyển staging sang storage chung.
- Job thất bại rõ ràng có thể thử lại theo chính sách giới hạn. Nếu kết quả upload lên File Storage Platform không chắc chắn, không tự gửi lại khi chưa có idempotency key hoặc API tra cứu kết quả theo request ID; đánh dấu `uncertain` để đối soát và dọn file mồ côi.
- Client không đưa `uploadId` vào `attachmentIds` của API gửi tin. Sau khi job `ready`, dùng `attachmentId` hiện có; đổi hội thoại hoặc reload vẫn xem lại được job của chính người dùng.

## Điều kiện trước khi triển khai

- Kiểm tra ingress nhận được body đến 512 MiB cộng headers và không đóng kết nối trước khi Node nhận đủ. Đo thời điểm/byte bị ngắt, log proxy, dung lượng file và mã phản hồi. `502`/`ECONNRESET` hiện tại là sự cố riêng.
- File Storage Platform nên hỗ trợ idempotency key hoặc tra cứu upload theo request ID để retry an toàn khi kết quả không rõ. Nếu chưa có, giữ trạng thái `uncertain` và quy trình đối soát thay vì tự retry.
- Dung lượng volume tạm đáp ứng file đang nhận, file MP4 đã remux và job đang chờ; đặt giới hạn tổng dung lượng/tuổi job và cảnh báo khi gần đầy.

## Ngoài phạm vi

- Upload theo chunk hoặc tiếp tục từ byte đã gửi. Đây là hạng mục riêng và cần giao thức resumable.
- Browser upload trực tiếp vào File Storage Platform.
