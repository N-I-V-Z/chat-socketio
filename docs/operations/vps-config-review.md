# Rà soát cấu hình VPS

Tài liệu này dựa trên `docker compose config` và `docker compose ps` của VPS do chủ dự án cung cấp ngày 2026-12-16. `docker-compose.yml` trong repository chỉ dùng cho local; không áp dụng file đó lên VPS.

## Trước khi merge nhánh triển khai

1. `docker compose ps` cho thấy Docker bind 1433 và 29092 trên các interface của VPS; chủ dự án xác nhận Instabox **không publish** hai cổng này ra ngoài. Docker bind và quyền truy cập từ Internet là hai lớp khác nhau. Khi rà soát firewall/Instabox sau này, kiểm tra lại việc không thể truy cập chúng từ mạng ngoài; không suy ra từ `docker compose ps` rằng hai cổng đang công khai.
2. Healthcheck `server` hiện gọi tên miền Instabox và container đang healthy. Giữ nguyên cách này. Script deploy cũng sẽ kiểm tra `/readyz` qua tên miền API và trang client qua tên miền frontend lấy từ GitHub Actions secrets hiện có.
3. Thuộc tính `version: '3.8'` trong Compose VPS tạo cảnh báo obsolete. Có thể xóa dòng này khi chỉnh file lần tới; nó không ảnh hưởng việc chạy hiện tại.
4. `MSSQL_PID: Developer` hiện có trong Compose VPS. Xác nhận edition và điều kiện cấp phép phù hợp với mục đích sử dụng trước khi chuyển edition; việc đổi edition có thể đòi hỏi kiểm tra dữ liệu và dung lượng.
5. `COOKIE_SECURE: "true"` đã có. Bản server mới bật `DB_ENCRYPT` trong production theo mặc định. Chế độ `DB_TRUST_SERVER_CERTIFICATE=true` vẫn được dùng cho chứng chỉ SQL tự ký hiện tại; khi đã cài chứng chỉ được tin cậy và xác nhận hostname kết nối, đặt `DB_TRUST_SERVER_CERTIFICATE=false` rồi kiểm tra `/readyz`.
6. Thiết lập `VPS_SSH_PRIVATE_KEY` và `VPS_KNOWN_HOSTS` theo [README](../../README.md) trước khi merge. Workflow deploy mới sẽ dừng nếu thiếu hai secret này.

## Kiểm tra sau thay đổi

- `docker compose ps` cho thấy `db`, `kafka` và `server` healthy; healthcheck qua tên miền Instabox và `curl -fsS https://5000-agq5gg3qtdxpwrkzecxbotghnq.instabox.tech/readyz` trả HTTP 200.
- Kiểm tra từ một mạng bên ngoài rằng Instabox vẫn không cho truy cập 1433/29092. Việc Docker bind `0.0.0.0` trong `docker compose ps` không thay thế phép kiểm tra này.
- Đăng nhập, tải hội thoại, gửi tin và mở cuộc gọi trên trình duyệt sau khi server mới chạy.
- Thử SSH với host key đã xác minh trước khi merge. Không lấy kết quả `ssh-keyscan` chưa đối chiếu fingerprint làm nguồn tin cậy duy nhất.

## Dữ liệu và dung lượng

Hiện chưa có backup SQL Server và chủ dự án muốn tránh dùng thêm dung lượng VPS. Không có backup nghĩa là lỗi ổ đĩa, xóa nhầm hoặc migration hỏng có thể mất toàn bộ dữ liệu chat. Khi có ngân sách lưu trữ, cân nhắc tạo backup ngắn hạn rồi chuyển ngay ra nơi lưu ngoài VPS, kiểm tra bản sao và xóa bản tạm; chọn lịch và thời gian giữ theo dung lượng thực tế.
