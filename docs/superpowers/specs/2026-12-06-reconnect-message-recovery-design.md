# Khôi phục tin nhắn sau khi kết nối lại

## Mục đích

Người dùng đang mở một hội thoại không phải reload trang để thấy tin được gửi trong lúc socket mất kết nối. SQL Server là nguồn dữ liệu; sự kiện Socket.IO chỉ giúp hiển thị nhanh khi đang online.

## Phạm vi phiên bản đầu

- Khi socket kết nối lại sau ít nhất một lần kết nối thành công trong phiên trang, client lấy bù tin cho các hội thoại đã có trong TanStack Query cache. Lần kết nối đầu tiên không tạo lượt lấy bù vì truy vấn lịch sử ban đầu đã chạy qua HTTP.
- API trả tin có `MessageId` lớn hơn cursor, theo thứ tự tăng dần, tối đa 30 tin mỗi lượt. Có `hasMore` và `nextCursor` để lấy nhiều lượt khi cần.
- API chỉ cho thành viên hội thoại đọc; hội thoại không thuộc người gọi trả 404 như API lịch sử hiện tại. `beforeMessageId` và `afterMessageId` không được dùng cùng lúc.
- Client hợp nhất theo `MessageId`, giữ thứ tự và không tạo tin trùng khi cùng tin cũng đến qua socket. Lấy bù không thay đổi read receipt chỉ vì tin được tải về.
- Mỗi hội thoại lấy bù tối đa 300 tin mỗi lần reconnect để giới hạn dữ liệu và bộ nhớ. Nếu còn tin sau mức đó, bỏ cache lịch sử của hội thoại đó và tải lại trang mới nhất; lịch sử cũ vẫn xem được khi cuộn lên. Không hiển thị một danh sách có khoảng trống mà người dùng không nhận biết.
- Nếu yêu cầu lấy bù lỗi, giữ dữ liệu đang có và báo rõ rằng cần tải lại trang để thử lại. Một lượt lấy bù cũ không được ghi lại dữ liệu sau logout hay khi cache đã bị xóa.

## Ngoài phạm vi

- Không lưu toàn bộ sự kiện socket để phát lại.
- Không thêm Web Push, trạng thái offline hay đồng bộ đa thiết bị ngoài dữ liệu hội thoại hiện có.
- Không thay đổi cách gửi tin, upload file hoặc chính sách quyền truy cập file.

## Các hướng đã cân nhắc

| Hướng                                      | Đánh đổi                                                                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chỉ refetch trang mới nhất                 | Nhỏ nhất nhưng bỏ khoảng giữa nếu có hơn 30 tin mới mà vẫn giữ cache cũ.                                                                                      |
| Bật Socket.IO connection state recovery    | Hữu ích cho mất kết nối ngắn, nhưng không thay thế lấy lại dữ liệu từ SQL Server sau gián đoạn dài; cần xem tương thích với Redis adapter và middleware auth. |
| API phân trang theo cursor tăng dần (chọn) | Đủ tin sau gián đoạn dài, kiểm soát phân quyền qua API hiện có; cần quản lý cache và giới hạn lấy bù.                                                         |

## Điều kiện hoàn thành

1. Mất socket rồi nhận 35 tin: hội thoại hiển thị đủ 35 tin mới, đúng thứ tự, không trùng dù có một sự kiện socket đến đồng thời.
2. Người không thuộc hội thoại không lấy được tin theo cursor.
3. Sau hơn 300 tin mới, UI tải lại trang mới nhất và vẫn tải được lịch sử cũ bằng phân trang.
4. Logout trong lúc lấy bù không đưa tin riêng tư trở lại cache.
5. Test server, client và build production đạt; kiểm tra trên staging bằng ngắt mạng rồi kết nối lại.
