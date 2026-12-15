# Kế hoạch nâng cấp sau audit codebase — 2026-12-15

## Phạm vi và nguồn

Tài liệu này chuyển các phát hiện trong cuộc audit full-stack ngày 2026-12-15 thành yêu cầu có thể triển khai. Căn cứ là mã trên `main` tại thời điểm audit; cấu hình VPS, dữ liệu thật và kết quả tải production không có trong workspace. Mọi thay đổi đi qua nhánh và PR, không commit hay push trực tiếp lên `main`.

## Giai đoạn 1 — độ đúng, bảo mật và khả năng phục hồi

- **P1 — CI/CD:** PR chạy server tests, client tests và production build bằng công cụ sẵn có; không khởi tạo thêm SQL Server cho CI. Deploy chỉ chạy sau merge, image gắn commit SHA thay vì chỉ `latest`, SSH xác minh host key đã ghim, không chép Docker Hub password thành file còn sót trên VPS. Sau deploy gọi `/readyz`; khi không healthy phải trả về image trước. Không lấy pre-commit hook làm cổng CI.
- **P2 — cấu hình production:** `docker-compose.yml` trong repo chỉ dùng cho local và **không phải** bản Compose trên VPS. Trước khi kết luận về cổng, mạng hoặc SQL edition production, thu thập cấu hình đã lược bỏ bí mật và `docker compose config` ngay trên VPS. Nếu SQL Server/Kafka đang publish ra mọi interface thì sửa trong cấu hình VPS thực tế; API chỉ mở sau reverse proxy phù hợp. Refresh cookie bắt buộc `Secure` trên HTTPS. Kết nối SQL Server production bật encryption và xác thực chứng chỉ khi chuỗi kết nối/certificate được xác minh. Không tạo hay áp dụng Compose production trong repo từ giả định về VPS.
- **P3 — backup:** Có lịch backup SQL Server, bản sao ngoài VPS, chính sách giữ bản và kiểm tra `RESTORE VERIFYONLY`. Runbook ghi RPO/RTO và cách xử lý khi migration thất bại; diễn tập restore toàn phần chỉ lên lịch khi có đủ dung lượng hoặc môi trường hiện hữu phù hợp, không tạo thêm SQL Server chỉ cho test.
- **C1 — presence:** `presenceChanged` chỉ tới người dùng là bạn bè được chấp nhận của chủ thể và chính chủ thể khi cần đồng bộ nhiều tab. Bỏ phát `io.emit` toàn cục. Hủy kết bạn ngăn phát tiếp; không phát thông báo mới khi hủy kết bạn.
- **C2 — unread:** Tin `Message.deletedAt IS NOT NULL` không tính vào unread summary và Web Push. Gỡ tin trước khi người nhận đọc phải làm mới badge ở client.
- **C3 — API lịch sử cũ:** `GET /api/v1/messages` không được trả toàn bộ hội thoại. Trước khi bỏ API, xác nhận không còn client sử dụng; trả `410` với đường dẫn API cursor thay thế trong bản API tiếp theo. API `/conversations/:id/messages` tiếp tục trả tối đa 30 tin/trang.

## Giai đoạn 2 — mã nguồn, truy vấn và kiểm thử

- **M1 — trách nhiệm module:** Tách phần upload và call signaling khỏi `client/src/features/chat/Chat.jsx`; tách đọc/ghi/mutation trong `server/services/messageService.js`; tách staging, worker và cleanup của upload. Mỗi bước phải giữ hợp đồng API và hành vi hiện tại, có test hồi quy trước khi di chuyển.
- **M2 — dữ liệu có kiểu:** Chuẩn hóa parse/validation ID và body tại ranh giới HTTP; dùng Zod đã có ở server. Tạo hợp đồng DTO rõ ràng cho auth/chat/notification ở client bằng TypeScript hoặc JSDoc được `tsc --noEmit` kiểm tra theo từng cụm; không chuyển toàn bộ dự án trong một commit.
- **M3 — hiệu năng SQL:** Đo p95, logical reads và execution plan trên dữ liệu đại diện cho `searchMessages` (`CHARINDEX`) và `getUnreadSummary`. Quyết định chỉ mục hoặc Full-Text Search sau khi có số đo; không khẳng định một index sẽ giải quyết truy vấn không sargable trước khi đo.
- **M4 — lịch sử thông báo:** Badge có truy vấn đếm nhẹ riêng; danh sách lịch sử chỉ tải khi mở và khi có sự kiện mới, không tự refetch toàn bộ các trang mỗi 30 giây. Loại bỏ API thông báo cũ suy ra từ Friendship sau khi xác minh không còn client dùng.
- **M5 — kiểm thử và quan sát:** Không thêm SQL Server dùng một lần cho test vì giới hạn tài nguyên hiện tại. Tăng test đơn vị/hợp đồng dùng mock cho các luồng rủi ro, dùng smoke check trên môi trường hiện có sau deploy khi phù hợp. Có dashboard và alert cho readiness, outbox/Kafka lag, lỗi worker upload, dung lượng staging, 5xx và thời gian truy vấn.

## Giai đoạn 3 — tính năng và quy mô

- **S1 — xem xét lưu trữ dùng chung:** Đây là chủ đề cần thảo luận, chưa phê duyệt triển khai. Trước hết xác nhận nhu cầu nhiều API replica, tài nguyên VPS, dung lượng/tốc độ upload và phương án lưu trữ khả thi. So sánh duy trì một replica, volume dùng chung và object storage về chi phí, độ bền, độ trễ, cách xử lý file tạm/cleanup, vận hành và khôi phục. Chỉ sau khi chọn phương án mới lập kế hoạch triển khai chi tiết; không tăng replica với file/lock cục bộ hiện tại.
- **F1 — kiểm soát liên hệ:** Người dùng có thể chặn một người. Chặn đơn phương xóa quan hệ bạn bè/lời mời hiện có, ngăn tra cứu mã của nhau, lời mời mới, DM và cuộc gọi; mở chặn không tự kết bạn lại. Không phát thông báo khi chặn/mở chặn. Cho tắt thông báo theo hội thoại và lưu trữ hội thoại; lưu trữ không xóa lịch sử.
- **F2 — chat nhóm:** Nhóm có owner, admin và member; chỉ thành viên hiện tại được xem và gửi. Thành viên mới chỉ thấy tin từ sau thời điểm gia nhập; người rời nhóm không đọc tiếp lịch sử/file. Chỉ owner/admin mời hoặc xóa member; chỉ owner chuyển quyền owner rồi mới rời nhóm. Unread, file và realtime kiểm tra membership ở server. Thiết kế nhóm không thay đổi quyền của DM hiện tại.

## Thứ tự và tiêu chí chung

Làm P1–P3, C1–C3 trước; M1–M5 theo sau; F1/F2 là các nhánh công việc độc lập sau khi nền tảng ổn định. S1 là bước khảo sát và thảo luận, không phải hạng mục đã chốt triển khai. Mỗi thay đổi mã có test phù hợp, full `npm run validate` trước PR và commit nhỏ theo một mục đích. Nếu một quyết định phụ thuộc dữ liệu production hoặc cấu hình VPS, nhiệm vụ đầu tiên là thu thập số đo hoặc xác minh cấu hình; không tự suy diễn kết quả.

Các implementation plan đi kèm:

1. `docs/superpowers/plans/2026-12-15-production-hardening.md` — P1–P3, M5 phần vận hành.
2. `docs/superpowers/plans/2026-12-15-chat-correctness-and-performance.md` — C1–C3, M3–M4.
3. `docs/superpowers/plans/2026-12-15-codebase-maintainability.md` — M1–M2.
4. `docs/superpowers/plans/2026-12-15-shared-storage-assessment.md` — S1, khảo sát và thảo luận trước khi quyết định.
5. `docs/superpowers/plans/2026-12-15-contact-controls.md` — F1.
6. `docs/superpowers/plans/2026-12-15-group-chat.md` — F2.
