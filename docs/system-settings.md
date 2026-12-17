# Cài đặt hệ thống

Trang `/admin/system-settings` dành cho quản trị viên. Tài khoản nhân viên và tài khoản demo không gọi API cài đặt. Trang dùng chung thanh điều hướng và tiêu đề với Quản lý nhân viên. Nút Tải lại cập nhật tab hiện tại. Mở Tài khoản của tôi trong thanh điều hướng để xem hồ sơ.

## Vận hành chung

Tab mặc định `?tab=settings` cũng mở khi dùng liên kết cũ `?tab=robot-camera`.

- Nhập thời gian báo robot mất kết nối từ 10 đến 3.600 giây, dùng nút tăng giảm từng giây hoặc chọn nhanh 15 giây, 30 giây, 1 phút hay 2 phút. Hoàn tác khôi phục giá trị đã tải. Nút Lưu thay đổi gửi giá trị mới lên máy chủ.
- Xem phòng tiếp nhận SOS và kiểm tra phòng, tầng còn hoạt động. Để đổi phòng hãy mở Quản lý phòng trong Thông tin bệnh viện. Việc phân công phụ thuộc vào nhân viên đang trực. Nhãn Đã cấu hình chỉ xác nhận phòng đã được thiết lập.
- Phần kết nối MQTT hiển thị trạng thái tại thời điểm quan sát của máy chủ. Dùng Tải lại để cập nhật hoặc Xem chẩn đoán MQTT để kiểm tra chi tiết.
- Các thông số kỹ thuật khác chỉ cho phép xem. Các lối tắt dẫn tới Thiết lập vận hành, Giọng nói & kịch bản và Trạng thái robot.

## Chẩn đoán MQTT

Trang quét bản đồ mở thẳng `?tab=mqtt`. Tab hiển thị tình trạng máy chủ, số phiên robot sẵn sàng, khả năng phát lệnh mới, tín hiệu gần nhất và các hàng đợi. Khi không phát được lệnh, giao diện nêu nguyên nhân dựa trên trạng thái máy chủ trả về.

Mục Điều khiển điều phối yêu cầu lý do thay đổi. Yêu cầu PUT gửi `mode`, `dispatchHalted`, `expectedRevision` và `note`. Chế độ chỉ chuyển tiếp từng bước. Khi gặp lỗi 409, trang tải lại trạng thái để quản trị viên kiểm tra. Tạm ngừng phát lệnh mới vẫn cho phép robot tiếp tục lệnh đang chạy.

## Lưu trữ dữ liệu

Tab `?tab=retention` hiển thị chính sách có hiệu lực. Điều chỉnh mở biểu mẫu ngay dưới nhóm được chọn. Có thể lưu giá trị riêng bằng với mặc định hiện tại. Cảnh báo và người nhận cảnh báo dùng chung `retention.alert_days` và `retention.alert_mode`.

Xem trước gửi POST với `?dryRun=true` và không gửi nội dung. Thực hiện xử lý cần kết quả xem trước hợp lệ, máy chủ cho phép thực thi và xác nhận của quản trị viên. Lưu cấu hình, tải lại hoặc chuyển nhóm đang chỉnh sẽ hủy kết quả xem trước. Chế độ lưu trữ sao lưu trước khi xóa bản gốc. Chế độ xóa hết hạn xóa trực tiếp.

## Kiểm thử

Các bài kiểm thử dùng API giả lập. Chạy Vite ở một cửa sổ dòng lệnh riêng.

```powershell
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5187 --strictPort
```

Trong cửa sổ thứ hai, chạy các lệnh sau.

```powershell
node --test tests/system-settings.test.mjs tests/backend-contract.test.mjs
$env:TEST_URL = 'http://127.0.0.1:5187'
node tests/system-settings.browser.mjs
node tests/room-sos.browser.mjs
npm.cmd run build
```

Kiểm thử giao diện so sánh thanh điều hướng, lề trang, tiêu đề và nút thao tác của cả ba tab với trang Quản lý nhân viên ở chiều rộng 320, 390, 768, 1.100, 1.366, 1.500 và 1.586 px. Kiểm thử cũng kiểm tra căn chỉnh các trường trong mục Cấu hình xử lý. Ảnh nằm trong `.workstation-build/system-settings/`.
