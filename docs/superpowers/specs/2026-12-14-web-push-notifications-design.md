# Thông báo web và thông báo tổng

## Mục tiêu

Người dùng tự bật Web Push cho từng trình duyệt để nhận tin khi không có tab chat đang hiển thị. Trong ứng dụng, biểu tượng chuông hiển thị tổng số tin chưa đọc và danh sách hội thoại có tin chưa đọc.

## Hành vi

- Chỉ yêu cầu quyền trình duyệt sau khi người dùng bấm bật. API đăng ký yêu cầu access token và trusted origin. Mỗi endpoint thuộc tối đa một tài khoản.
- Push chứa tổng số tin chưa đọc, không chứa nội dung tin, tên người gửi hay mã hội thoại. Service worker chỉ hiển thị khi không có tab chat đang hiển thị; dùng cùng một notification tag để thay thế thông báo cũ.
- Chuông lấy số chưa đọc từ API hiện có. Chọn hội thoại từ danh sách đưa người dùng tới hội thoại đó. Không tự đánh dấu đã đọc khi xem chuông.
- Subscription gắn với family ID của phiên đăng nhập. Tắt trên thiết bị xóa subscription ở server và browser. Đăng xuất xóa subscription của phiên đó ở server trước khi hoàn tất đăng xuất; server dọn endpoint đã hết hạn khi gửi.
- Web Push chỉ khả dụng trên secure context/localhost khi cấu hình VAPID đầy đủ. Các trình duyệt không hỗ trợ có trạng thái rõ ràng.

## Rủi ro và giới hạn

Push service và Kafka đều có thể trễ hoặc từ chối; SQL Server vẫn là nguồn đúng cho tổng chưa đọc. Trên nhiều thiết bị, mỗi thiết bị đã bật nhận một thông báo tổng riêng. Push không thay thế cập nhật realtime trong ứng dụng.
