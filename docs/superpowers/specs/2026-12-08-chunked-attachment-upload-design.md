# Thiết kế upload file theo chunk và xử lý bất đồng bộ

> Cập nhật 2026-12-12: Phần chat server → File Storage Platform one-shot trong thiết kế này đã được thay bằng `docs/superpowers/specs/2026-12-12-resumable-storage-upload-design.md`. Luồng browser → chat server vẫn giữ nguyên.

## Bối cảnh và mục tiêu

Production ngắt `PUT /api/v1/conversations/:id/attachments` khi một file 50 MB mới gửi được khoảng 89% sau gần hai phút. Node ghi `ECONNRESET` trong lúc đọc body, trước FFmpeg và trước File Storage Platform. Đổi riêng bước xử lý sau upload thành bất đồng bộ không cứu được request bị ngắt khi đang gửi body.

Thay request lớn từ trình duyệt bằng các request nhỏ, mỗi request tối đa 4 MiB. Sau khi nhận đủ file, chat server trả `202` và xử lý FFmpeg/File Storage Platform bằng job bền vững. Trình duyệt theo dõi job đến khi attachment `ready`. File Storage Platform vẫn chỉ nhận một upload server-to-server như hiện tại.

## API và trạng thái

1. `POST /api/v1/conversations/:conversationId/attachment-uploads` nhận JSON `{ originalName, contentType, sizeBytes }`, kiểm tra 1–512 MiB, loại file hiện hỗ trợ, quyền thành viên, số file chưa gửi và dung lượng staging. Trả `201 { uploadId, chunkSizeBytes: 4194304, nextOffset: 0 }`.
2. `PUT /api/v1/attachment-uploads/:uploadId/chunks` nhận raw `application/octet-stream`, `Content-Range: bytes <start>-<end>/<total>` và `Content-Length` đúng bằng độ dài chunk, tối đa 4 MiB. Mỗi session chỉ xử lý một chunk tại một thời điểm. Chỉ chấp nhận chunk bắt đầu ở `nextOffset`; retry chunk đã ghi với cùng byte được trả lại offset hiện tại, byte khác bị `409`. Server ghi và `fsync` chunk trước khi cập nhật offset trong SQL Server. Trả `200 { nextOffset }`.
3. `POST /api/v1/attachment-uploads/:uploadId/complete` chỉ chuyển `receiving → queued` khi `nextOffset === sizeBytes` và file tạm đúng kích thước. Trả `202 { uploadId, status: "queued" }`; lặp lại request trả cùng trạng thái, không tạo job khác.
4. `GET /api/v1/attachment-uploads/:uploadId` trả `{ uploadId, status, nextOffset, sizeBytes, attachment?, errorCode? }` cho người tạo còn là thành viên hội thoại. `attachment` chỉ xuất hiện khi `ready`.
5. `DELETE /api/v1/attachment-uploads/:uploadId` yêu cầu hủy session/job chưa gắn tin; việc xóa file tạm và file storage nếu đã tạo được thực hiện theo trạng thái thực tế.

Trạng thái SQL Server: `receiving`, `queued`, `optimizing`, `uploading`, `ready`, `failed`, `uncertain`, `canceled`. `ready` có đúng một `attachmentId`. Worker xử lý tối đa hai job; khi restart, `queued` và `optimizing` chưa upload storage có thể chạy lại. Nếu chết hoặc mất response trong pha `uploading`, đánh dấu `uncertain` và không gửi lại file tới File Storage Platform khi chưa có idempotency key hoặc API tra cứu upload theo request ID.

## Client và trải nghiệm

- Hai file được tải lên song song như hiện tại; các chunk của **mỗi file** gửi tuần tự. Sau lỗi mạng trong cùng phiên trang, client đọc `nextOffset` rồi retry chunk còn thiếu tối đa ba lần với backoff. Đã gửi đủ chunk thì UI hiển thị “Đang xử lý...” và poll trạng thái đến `ready`/`failed`/`uncertain`.
- Chỉ `attachmentId` từ job `ready` mới được đưa vào API gửi tin. Đổi hội thoại hoặc reload vẫn hiển thị job đã hoàn tất phần gửi. Nếu reload khi còn đang gửi chunk, browser không còn `File` để tiếp tục: UI báo cần chọn lại file và tạo session mới; session cũ hết hạn sẽ được dọn.
- Giữ endpoint upload một request hiện tại tạm thời cho tab client cũ trong giai đoạn chuyển đổi; client mới dùng giao thức chunk.

## Bảo mật và vận hành

- Mọi endpoint cần JWT; mutation cần origin tin cậy; kiểm tra người tạo và quyền hội thoại ở mỗi request. Không đưa API key, đường dẫn file tạm hoặc ticket vào response/log.
- Lưu file trên `CHAT_UPLOAD_TMP_DIR` đã mount volume. Giới hạn tổng dung lượng staging được **đặt trước** mặc định 2 GiB (MP4 đặt trước gấp đôi kích thước để còn chỗ cho bản remux) và giữ ít nhất 1 GiB trống trên filesystem; từ chối session mới khi không đủ chỗ. Dọn session `receiving` không hoạt động quá 24 giờ và file tạm của job kết thúc; không xóa file của job còn sống dựa trên tuổi file đơn thuần. Phiên bản đầu chạy một server như Compose hiện tại; nếu chạy nhiều replica, cần volume chia sẻ và khóa session phân tán.
- Vì một chunk tối đa 4 MiB, ingress chỉ cần chấp nhận request nhỏ hơn 5 MiB. Đường `complete` không chờ FFmpeg/storage. Vẫn cần kiểm tra timeout/giới hạn thực tế của ingress bằng thử nghiệm production.
- Không cần File Storage Platform hỗ trợ chunk/resumable cho phiên bản này. Nên đề nghị họ hỗ trợ idempotency key hoặc tra cứu upload theo request ID để xử lý `uncertain` an toàn và tránh file mồ côi.

## Nghiệm thu

- Upload file MP4 50 MB qua ingress không còn request đơn 50 MB; từng chunk thành công, job đi tới `ready`, video mới phát trước khi tải hết và tua được.
- Ngắt mạng giữa chunk và gửi lại chunk đã nhận trong cùng phiên trang: không lặp byte hoặc tạo hai attachment. Reload khi chưa gửi đủ chunk báo rõ phải chọn lại file.
- Restart server sau `complete` không làm mất job; lỗi storage rõ ràng cho `failed`, kết quả mơ hồ cho `uncertain` và không tự retry upload.
- User khác hoặc người rời hội thoại không đọc/sửa session; session hủy/hết hạn được dọn mà không xóa nhầm file đã gắn vào tin.
