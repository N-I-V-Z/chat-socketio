# Thiết kế upload session từ chat server sang File Storage Platform

## Bối cảnh

Luồng trình duyệt → chat server đã gửi từng chunk 4 MiB và xử lý bất đồng bộ. Luồng chat server → File Storage Platform vẫn gửi một multipart request; gateway InstaBox Free chỉ nhận request tối đa 32 MiB nên file lớn trả 502. Thiết kế này thay thế riêng phần upload upstream của thiết kế `2026-12-08-chunked-attachment-upload-design.md`; API browser, giới hạn 512 MiB và luồng chat không đổi.

## Hành vi

- Sau FFmpeg, dùng one-shot multipart chỉ khi kích thước **file thực sự gửi** không quá 30 MiB. File lớn hơn dùng upload session của File Storage Platform. Endpoint đồng bộ cũ từ browser từ chối file >30 MiB với lỗi rõ ràng; client hiện tại vẫn dùng luồng chunk bất đồng bộ.
- Chat server tạo session bằng API key server-side, `folderName` hiện có, tên/MIME/kích thước thực của file. Gửi raw part tuần tự, mỗi part đúng `4194304` byte trừ part cuối; SHA-256 lowercase của từng part, `Content-Length` chính xác. Không gửi API key/session ID ra browser hoặc log.
- Sau `complete`, poll `GET` theo `Retry-After` cho đến `ready` hoặc `failed`; chỉ tạo `MessageAttachment` khi `ready` và đã kiểm tra metadata file. Trạng thái `processing` vẫn hiển thị “Đang xử lý...” qua API chat hiện có.
- Lưu session ID, nguồn file gốc/optimized, kích thước file thực và thời điểm poll tiếp theo trong SQL trước khi gửi part đầu. Nếu một PUT mất response, GET session để đối chiếu offset và SHA-256 part; chỉ gửi lại khi GET chứng minh part chưa ghi. 409 không được retry mù. Một session chỉ có một request part đang chạy.
- Sau restart, worker tiếp tục session đã lưu bằng GET; giữ chính xác file tạm đã dùng để gửi. Nếu session đã READY nhưng chat chưa tạo attachment, dùng lại `data.file.id` và chỉ tạo một attachment. Session creation trả kết quả mơ hồ trước khi lưu session ID, checksum/offset bất nhất, hoặc mất file tạm cần `uncertain` để đối soát thủ công, không tạo session/file thứ hai.
- Lỗi tạm thời khi GET/PUT/complete được retry có giới hạn và để job chờ lần sau; không chiếm worker slot mãi. Session hết hạn hoặc `failed` chuyển sang `failed` với mã lỗi ổn định. Hủy khi còn `uploading` gọi DELETE session; nếu đã processing/ready, chờ READY rồi dùng luồng xóa file hiện có. Không xóa file có thể đã gắn vào tin.
- Giữ one-shot ≤30 MiB, avatar và download như hiện tại. Không thêm biến môi trường bắt buộc. Một server replica và volume staging bền vững là điều kiện triển khai hiện tại.

## Nghiệm thu

- File MP4 khoảng 50 MiB đi qua browser chunks và storage parts ≤4 MiB, không còn request upstream >32 MiB; trạng thái chat đi đến `ready`, file/video tải được.
- Mất response PUT/complete, restart khi đang gửi và restart khi storage processing không tạo file hay attachment trùng.
- Hủy, hết hạn, storage failed và thiếu file tạm giải phóng quota an toàn hoặc để lại trạng thái `uncertain` có thể đối soát; không lộ khóa trong log.
