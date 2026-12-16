# Rà soát cấu hình VPS

Tài liệu này dựa trên bản Compose VPS được chủ dự án cung cấp ngày 2026-12-15. `docker-compose.yml` trong repository chỉ dùng cho local; không áp dụng file đó lên VPS.

## Trước khi merge nhánh triển khai

1. Trong `~/apps/chat-app` trên VPS, kiểm tra `docker compose config` và `docker compose ps` tại **đúng thư mục triển khai**. Chỉ chia sẻ bản cấu hình đã xóa password, token và API key.
2. Bỏ `ports: ["1433:1433"]` của `db` và `ports: ["29092:29092"]` của `kafka` trong Compose VPS nếu không có client ngoài Docker đang dùng hai cổng đó. Server vẫn truy cập `db:1433` và `kafka:9092` qua mạng Compose. Nếu cần quản trị SQL từ VPS, dùng kết nối cục bộ/tunnel có xác thực thay vì mở cổng công khai.
3. Healthcheck của `server` hiện gọi tên miền Instabox từ trong container. Đổi sang `http://127.0.0.1:5000/readyz` để kiểm tra chính tiến trình trong container. Kiểm tra cách Instabox publish cổng 5000/3000 trước khi thay đổi binding của hai dịch vụ ứng dụng.
4. `MSSQL_PID: Developer` hiện có trong Compose VPS. Xác nhận edition và điều kiện cấp phép phù hợp với mục đích sử dụng trước khi chuyển edition; việc đổi edition có thể đòi hỏi kiểm tra dữ liệu và dung lượng.
5. `COOKIE_SECURE: "true"` đã có. Bản server mới bật `DB_ENCRYPT` trong production theo mặc định. Chế độ `DB_TRUST_SERVER_CERTIFICATE=true` vẫn được dùng cho chứng chỉ SQL tự ký hiện tại; khi đã cài chứng chỉ được tin cậy và xác nhận hostname kết nối, đặt `DB_TRUST_SERVER_CERTIFICATE=false` rồi kiểm tra `/readyz`.
6. Thiết lập `VPS_SSH_PRIVATE_KEY` và `VPS_KNOWN_HOSTS` theo [README](../../README.md) trước khi merge. Workflow deploy mới sẽ dừng nếu thiếu hai secret này.

## Kiểm tra sau thay đổi

- `docker compose config` không còn publish 1433/29092 nếu đã bỏ hai cổng.
- `docker compose ps` cho thấy `db`, `kafka` và `server` healthy; `curl -fsS http://127.0.0.1:5000/readyz` trên VPS trả HTTP 200.
- Đăng nhập, tải hội thoại, gửi tin và mở cuộc gọi trên trình duyệt sau khi server mới chạy.
- Thử SSH với host key đã xác minh trước khi merge. Không lấy kết quả `ssh-keyscan` chưa đối chiếu fingerprint làm nguồn tin cậy duy nhất.

## Dữ liệu và dung lượng

Hiện chưa có backup SQL Server và chủ dự án muốn tránh dùng thêm dung lượng VPS. Không có backup nghĩa là lỗi ổ đĩa, xóa nhầm hoặc migration hỏng có thể mất toàn bộ dữ liệu chat. Khi có ngân sách lưu trữ, cân nhắc tạo backup ngắn hạn rồi chuyển ngay ra nơi lưu ngoài VPS, kiểm tra bản sao và xóa bản tạm; chọn lịch và thời gian giữ theo dung lượng thực tế.
