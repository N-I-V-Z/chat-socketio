# Định hướng phát triển chat — 2026-12-06

## Giả định và phạm vi

- Sản phẩm trước mắt là web chat riêng tư giữa hai người; ưu tiên trải nghiệm dùng hằng ngày và độ tin cậy trước khi mở rộng sang nhóm.
- Đây là roadmap để chọn việc tiếp theo, chưa phải đặc tả hay lệnh triển khai tất cả hạng mục. Mỗi hạng mục độc lập cần một đặc tả và implementation plan riêng trước khi viết mã.
- Kích cỡ S/M/L là tương đối với codebase hiện tại, không phải cam kết thời gian. Thứ tự có thể đổi theo phản hồi của người dùng thực tế.

## Nền tảng đã có

Ứng dụng đã có hội thoại 1:1, phân trang lịch sử, số tin chưa đọc và trạng thái đã xem, trạng thái online, gọi thoại/video, avatar, file đính kèm, trang quản trị, audit log, Redis/Kafka và transactional outbox. Upload file hiện chạy tối đa hai lượt song song. Không nên tính lại các mục này như tính năng mới.

Hai giới hạn đáng chú ý trong mã hiện tại:

1. `useChatSocketConnection` chỉ làm mới danh sách người dùng và số tin chưa đọc khi kết nối lại. `useChatRealtimeMessages` thêm tin nhận được qua socket vào cache, nhưng socket không bảo đảm chuyển lại sự kiện đã lỡ trong lúc mất kết nối. Hội thoại đang mở có thể thiếu tin cho tới khi được tải lại.
2. `useCallMedia` chỉ cấu hình STUN. Cuộc gọi có thể không thiết lập được qua một số NAT hoặc mạng doanh nghiệp nếu không có TURN.

## Ba hướng đầu tư

| Hướng                   | Giá trị chính                                          | Đổi lại                                                          |
| ----------------------- | ------------------------------------------------------ | ---------------------------------------------------------------- |
| Tin cậy trước (đề xuất) | Ít bỏ lỡ tin, gọi ổn định hơn, dễ vận hành             | Ít thay đổi giao diện thấy ngay                                  |
| Tiện ích chat trước     | Tìm kiếm, thông báo, trả lời tin nhắn; dễ thấy giá trị | Rủi ro chất lượng hiện tại vẫn còn                               |
| Mở rộng nhóm trước      | Phục vụ nhóm và cộng đồng                              | Đụng mô hình thành viên, quyền, unread, gọi và file; chi phí lớn |

Đề xuất: hoàn thành một vòng tin cậy ngắn, rồi làm tiện ích chat. Chỉ bắt đầu chat nhóm khi có nhu cầu người dùng rõ ràng.

## Roadmap ưu tiên

| Thứ tự                        | Hạng mục                      | Phạm vi phiên bản đầu                                                                                                  | Kích cỡ         | Điều kiện / phụ thuộc                                                                                 | Tiêu chí nghiệm thu                                                                                    |
| ----------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1                             | Đồng bộ tin sau mất kết nối   | Lấy bù tin của hội thoại đang mở theo `MessageId`, phân trang nếu mất hơn 30 tin, chống trùng với sự kiện socket       | M               | SQL Server là nguồn dữ liệu; giữ kiểm tra thành viên ở API                                            | Ngắt socket, gửi trên 30 tin, kết nối lại: đủ tin đúng thứ tự, không trùng, không phải reload          |
| 2                             | Tìm kiếm nội dung tin nhắn    | Tìm trong một hội thoại 1:1, phân trang kết quả, chỉ người tham gia được tìm; hiển thị ngày và người gửi               | M               | Xác định giới hạn truy vấn và chiến lược chỉ mục từ dữ liệu thật                                      | Tìm được tin cũ chưa tải lên client; người ngoài hội thoại không xem được                              |
| 3                             | Thông báo web tùy chọn        | Thông báo khi có tin mới lúc tab không mở, cho phép bật/tắt theo thiết bị; không gửi nội dung nhạy cảm trong payload   | M/L             | HTTPS, service worker, Web Push, lưu và dọn subscription; cân nhắc trình duyệt mục tiêu               | Một tin sinh tối đa một thông báo hữu ích; tắt quyền hoặc logout thì không còn nhận                    |
| 3a — chỉ sau mục 3            | Bạn bè và lời mời kết bạn     | Mã bạn bè duy nhất; gửi, nhận và xử lý lời mời; chỉ bạn bè xuất hiện và nhắn tin                                       | L/XL            | **Chỉ triển khai sau khi mục 3 được nghiệm thu**; backfill mã và kiểm tra quyền ở server              | Chỉ bạn bè được liệt kê, tìm nhanh và nhắn tin; lời mời hoạt động đúng ở hai phía                      |
| 4                             | Cải thiện cuộc gọi            | TURN có cấu hình qua môi trường, thông báo lỗi kết nối rõ ràng, đo tỉ lệ kết nối thành công                            | M + hạ tầng     | Cần dịch vụ TURN và dự toán băng thông                                                                | Gọi được giữa hai mạng bị NAT chặt; không lộ thông tin đăng nhập TURN lâu hạn                          |
| 5                             | Trả lời và chỉnh sửa tin      | Trả lời theo `MessageId`; tác giả chỉ sửa tin văn bản trong khoảng thời gian được chốt sau khi lấy phản hồi người dùng | M/L             | Chính sách sửa/xóa, audit và đồng bộ realtime cần thiết kế trước                                      | Hai thiết bị thấy cùng trạng thái; không thể sửa tin của người khác                                    |
| 6                             | Chat nhóm                     | Tạo nhóm, mời/rời nhóm, vai trò, unread theo từng thành viên, file riêng tư theo membership                            | L/XL            | Tách kế hoạch cho mô hình dữ liệu, API, realtime, quyền và UI                                         | Người không thuộc nhóm không đọc được lịch sử/file; rời nhóm có chính sách truy cập rõ ràng            |
| Theo nhu cầu                  | Upload tiếp tục sau gián đoạn | Tải file lớn theo chunk và tiếp tục từ vị trí đã nhận                                                                  | L + bên lưu trữ | File Storage Platform cần API resumable/idempotency hoặc tra cứu upload theo request ID               | Mạng đứt giữa chừng không buộc gửi lại toàn bộ file và không tạo file mồ côi                           |
| Ưu tiên sau khi xử lý ingress | Upload bất đồng bộ            | Trả `202` sau khi server nhận đủ file; xử lý MP4/storage bằng job bền vững và hiển thị trạng thái đến khi `ready`      | L               | Ingress nhận đủ 512 MiB; volume tạm bền vững; cần idempotency hoặc đối soát khi storage trả lời mơ hồ | Người dùng không phải chờ FFmpeg/storage trong request; restart không mất job hoặc nhân đôi attachment |

**Cập nhật mục 4 (2026-12-15):** Mã ứng dụng đã hỗ trợ TURN bằng credential có hạn, lỗi kết nối rõ ràng và metrics kết quả kết nối. Người dùng xác nhận phần nghiệm thu cuộc gọi qua TURN giữa hai mạng NAT chặt đã ổn.

**Cập nhật nghiệm thu vận hành (2026-12-15):** Người dùng xác nhận upload file lớn qua ingress (bao gồm mất mạng và khởi động lại server), migration và luồng bạn bè trên SQL Server, cũng như migration và lịch sử thông báo đã ổn. Đây là xác nhận của người dùng; không phải kết quả kiểm thử trực tiếp từ môi trường làm việc cục bộ.

### Hạng mục 3a: Bạn bè và lời mời kết bạn — đã triển khai trên nhánh tính năng

**Trạng thái (2026-12-15):** Mã ứng dụng, migration, API và UI đã được triển khai sau hạng mục thông báo web. Người dùng xác nhận phần nghiệm thu migration trên SQL Server và luồng hai tài khoản đã ổn.

- **Mã bạn bè:** Tạo mã duy nhất ngay khi đăng ký; migration cấp mã cho mọi tài khoản cũ chưa có mã, chạy lại không đổi mã đã cấp. Người dùng xem và đổi mã của chính mình bất kỳ lúc nào. Chuẩn hóa mã trước khi lưu/tìm; ràng buộc duy nhất ở cơ sở dữ liệu và trả lỗi rõ ràng khi trùng mã, kể cả hai lượt đổi đồng thời. Đổi mã không làm mất quan hệ bạn bè đã có.
- **Thêm bạn:** Có nút “Thêm bạn mới”, tìm chính xác theo mã bạn bè để xem tài khoản và gửi lời mời. Không cho tự mời mình, mời người đã là bạn hoặc tạo hai lời mời đang chờ cho cùng một cặp; giới hạn tần suất tra cứu/gửi để tránh dò mã hàng loạt. Nếu đã có lời mời đến từ người đó, giao diện cho phép chấp nhận lời mời hiện có.
- **Lời mời kết bạn:** Tab riêng hiển thị hai nhóm lời mời đang chờ: **Đã gửi** và **Đã nhận**. Người gửi có thể gỡ lời mời chưa được chấp nhận; người nhận có thể đồng ý hoặc từ chối. Chỉ đúng người gửi/nhận mới được đổi trạng thái; thao tác lặp hoặc hai thao tác đồng thời phải có kết quả nhất quán. Khi đồng ý, hai phía cùng thấy nhau trong danh sách bạn bè. Dùng hệ thống thông báo đã hoàn thành để báo lời mời mới và lời mời được chấp nhận, theo chính sách payload của hệ thống đó.
- **Danh sách và quyền nhắn tin:** Danh sách liên hệ và “Tìm nhanh liên hệ” chỉ lấy những quan hệ bạn bè đã được chấp nhận; tìm nhanh chỉ lọc tập bạn bè này. Server kiểm tra quan hệ ở mọi đường tạo/mở hội thoại, gửi tin, tải lịch sử/tìm kiếm, file đính kèm và gọi thoại/video, kể cả API cũ và Socket.IO; ẩn nút ở UI không đủ để chặn nhắn người lạ.
- **Dữ liệu trước khi chuyển đổi:** Giữ nguyên hội thoại và tin nhắn cũ, nhưng không tự biến người từng trò chuyện thành bạn bè. Các cuộc trò chuyện với người chưa kết bạn không xuất hiện trong danh sách và không được mở/nhắn tiếp cho đến khi lời mời được chấp nhận; lúc đó lịch sử cũ lại hiển thị. Migration mã không được làm mất hoặc đổi ID tài khoản, hội thoại hay tin nhắn.

**Nghiệm thu:** Tài khoản mới và cũ đều có mã không trùng; đổi mã trùng bị từ chối mà mã hiện tại vẫn giữ nguyên; tìm theo mã và vòng đời lời mời hoạt động ở cả hai thiết bị; chỉ bạn bè được liệt kê, tìm nhanh và nhắn tin. Thử gọi trực tiếp API/Socket.IO với người chưa là bạn phải bị chặn. Chức năng thông báo đã vượt qua tiêu chí nghiệm thu của mục 3 trước khi bắt đầu mục 3a.

## Trình tự thực hiện đề xuất

### Đợt 1: độ tin cậy (mục 1)

1. Ghi đặc tả: định nghĩa tin nào cần lấy bù, giới hạn dữ liệu, hành vi khi đổi hội thoại hoặc mất mạng lần nữa.
2. Viết implementation plan riêng cho API lấy tin sau một `MessageId`, hợp nhất cache và kiểm thử mạng gián đoạn.
3. Triển khai theo test đỏ → xanh; đo số tin bị bỏ lỡ và thời gian đồng bộ. Chỉ phát hành khi kiểm thử với hơn một trang lịch sử đạt.

### Đợt 2: tìm lại và nhận biết tin (mục 2–3)

1. Làm tìm kiếm trước; dùng truy vấn phía server để tìm cả tin chưa tải, không quét toàn bộ lịch sử trong browser.
2. Đo truy vấn trên dữ liệu thử có kích thước gần production trước khi quyết định dùng `LIKE` hay SQL Server Full-Text Search.
3. Làm Web Push theo cơ chế opt-in; gửi ID hoặc thông tin tối thiểu, tải chi tiết sau khi mở ứng dụng.

### Đợt 3: tương tác và mở rộng (mục 4–6)

1. Bổ sung TURN và đo chất lượng cuộc gọi nếu gọi thoại/video là chức năng được dùng thường xuyên.
2. Chốt chính sách chỉnh sửa/xóa với người dùng rồi mới thay đổi mô hình tin nhắn và sự kiện realtime.
3. Thiết kế chat nhóm như một dự án riêng; không mở rộng ngầm các giả định 1:1 trong API hiện tại.

## Cách chọn việc sau đợt 1

- Nếu người dùng bỏ lỡ tin hoặc phải reload thường xuyên: tiếp tục ưu tiên đồng bộ và giám sát realtime.
- Nếu khó tìm lại thông tin: chọn tìm kiếm.
- Nếu người dùng không mở tab liên tục: chọn Web Push.
- Nếu nhiều cuộc gọi thất bại giữa các mạng: đưa TURN lên trước.
- Nếu nhu cầu cộng tác nhiều người đã được xác nhận: lập đặc tả chat nhóm riêng.

## Ghi chú nguồn

- Socket.IO chỉ bảo đảm chuyển sự kiện tối đa một lần theo mặc định; ứng dụng cần cơ chế lấy lại dữ liệu đã lỡ: https://socket.io/docs/v4/delivery-guarantees/
- Push API nhận thông báo qua service worker khi ứng dụng không mở: https://developer.mozilla.org/en-US/docs/Web/API/Push_API
- WebRTC có thể cần TURN khi kết nối trực tiếp không khả dụng: https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Connectivity
- Giới hạn, kiểm tra loại file và quét an toàn cần giữ khi mở rộng upload: https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html
