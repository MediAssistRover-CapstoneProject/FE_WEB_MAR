# Trung tâm khẩn cấp

Trang `/admin/emergency-center` sử dụng API backend, không tự tạo sự kiện phát hiện.
Admin có thể lọc danh sách đang diễn ra và lịch sử theo ba nguồn.

- `SOS`: người dùng bấm nút SOS; Admin giữ chế độ giám sát, Staff được phân công xử lý.
- `AI_SUSPECTED_FALL`: robot báo nghi té ngã; Admin hoặc Staff được phân công xác minh.
- `PATROL_RESTRICTED_INTRUSION` ghi nhận người vào vùng cấm khi robot tuần tra.

`SUSPECTED_FALL` là mã sự kiện phát hiện; các bản ghi cũ dùng mã này vẫn được
nhận diện khi hiển thị. Bộ lọc lịch sử gửi mã loại sự cố hiện tại `AI_SUSPECTED_FALL`.

## Cảnh báo vùng cấm trên Admin

Trang đọc `GET /api/v1/alerts` theo loại và chỉ nhận cảnh báo có `dataJson.detection_event_id`.
Đường dẫn từ chuông thông báo và tuần tra dùng `alertId`. Tài khoản Staff tiếp tục xử lý
qua màn hình cảnh báo hiện có. Các thao tác đọc lại cảnh báo và kiểm tra quyền trước khi gửi.

| Thao tác | API | Kết quả |
| --- | --- | --- |
| Tiếp nhận | `POST /api/v1/alerts/{id}/acknowledge` | `ACKNOWLEDGED`, hiển thị Đang xử lý |
| Xử lý xong | `POST /api/v1/alerts/{id}/resolve` | `RESOLVED`, chuyển vào lịch sử |
| Báo nhầm | `POST /api/v1/alerts/{id}/false-alarm` với `reason` từ 5 đến 500 ký tự | `RESOLVED` với `review_outcome=FALSE_ALARM` |

Khi mở chi tiết đang diễn ra, Admin xem video qua quyền quan sát của robot.
Nếu chưa có phiên, màn hình tạo phiên `MONITOR` theo `robotId`. Giao diện không chụp,
lưu hay truy vấn ảnh phát hiện cho vùng cấm. Khi mở lịch sử, bản đồ hiện ngay phía trên
kết quả xử lý. Người xem có thể phóng to bản đồ. Lịch sử không mở camera.
Vị trí người tại thời điểm phát hiện yêu cầu đúng mã và phiên bản bản đồ.
Vị trí robot là vị trí hiện tại và chỉ hiển thị khi có tín hiệu mới trên bản đồ tương ứng.

## API cho SOS và té ngã

| Nghiệp vụ | API |
| --- | --- |
| Danh sách đang diễn ra / lịch sử | `GET /api/v1/emergency-incidents` với `status`, `type`, `severity`, `mapId`, `from`, `to`, `page`, `size` |
| Chi tiết | `GET /api/v1/emergency-incidents/{id}` |
| Ảnh lúc phát hiện nghi té ngã, chỉ Admin | `GET /api/v1/emergency-incidents/{id}/snapshot` |
| Tiếp nhận | `POST /api/v1/emergency-incidents/{id}/acknowledge` |
| Bắt đầu xử lý SOS bấm nút | `POST /api/v1/emergency-incidents/{id}/start` |
| Xác nhận cần hỗ trợ sau khi xem camera té ngã | `POST /api/v1/emergency-incidents/{id}/confirm` |
| Xử lý xong | `POST /api/v1/emergency-incidents/{id}/resolve`, body `{ resolutionNote }` |
| Đóng hồ sơ | `POST /api/v1/emergency-incidents/{id}/close` |
| Báo động nhầm | `POST /api/v1/emergency-incidents/{id}/false-alarm`, body `{ resolutionNote }` |
| Vị trí ghi nhận khi nghi té ngã, kể cả hồ sơ đã xử lý | `GET /api/v1/emergency-incidents/{id}/location` |
| Đường đi bộ hỗ trợ khi `IN_PROGRESS` | `GET /api/v1/emergency-incidents/{id}/response-route` |
| Đối chiếu cặp vị trí đã ghi khi hồ sơ thiếu điểm hoặc máy chủ cũ trả 422 | `GET /api/v1/emergency-incidents/{id}/response-route/saved` |

Frontend đọc lại chi tiết trước khi gửi thao tác, kiểm tra ID, loại sự cố,
robot, người phụ trách, trạng thái và phiên bản bản ghi. Chỉ hiển thị thành công
khi phản hồi đúng ID và trạng thái đích. Ghi chú kết quả hoặc lý do báo nhầm là bắt buộc.

## Camera cho SOS và té ngã

Chỉ mở khi người dùng bấm nút. Kiểm tra `GET /api/v1/media/configuration`, tìm
phiên bằng `GET /api/v1/media-sessions`, tái sử dụng đúng robot và sự cố.
Nếu cần tạo mới, gửi `POST /api/v1/media-sessions` với
`{ robotId, incidentId, mode }`.

- Té ngã dùng `MONITOR`, không bật camera hoặc micro của máy người xem.
- SOS bấm nút dùng `ASSIST`; micro chỉ bật khi người dùng bấm nút trao đổi.
- Phiên `RINGING` gọi `POST /api/v1/media-sessions/{id}/accept`.
- Tham gia bằng `POST /api/v1/media-sessions/{id}/join-token`, kết nối LiveKit
  với credentials trả về; chỉ nhận video từ identity của đúng robot.
- Đọc trạng thái mỗi 3 giây qua `GET /api/v1/media-sessions/{id}`.
- Ngắt / rời giao diện kết thúc phiên đang sở hữu bằng
  `POST /api/v1/media-sessions/{id}/end`, body `{ reason: "INCIDENT_VIEW_CLOSED" }`.

Nút xác nhận té ngã yêu cầu phiên `MONITOR` của đúng sự cố, tài khoản, robot,
trạng thái `ACTIVE`, chưa hết hạn và video có khung hình mới. Hình đứng trên
5 giây, mất kết nối, mất trạng thái phiên hoặc đổi người phụ trách sẽ khóa xác nhận.
Trước `/confirm`, frontend đọc lại trạng thái phiên; backend vẫn quyết định điều
kiện xác minh cuối cùng. Mất camera không tự đóng hoặc tự đánh dấu báo động nhầm.

## Vị trí và bằng chứng

API trả tọa độ theo cm. Trang đổi sang mét và kiểm tra mã bản đồ cùng mã băm
trước khi vẽ. Chấm tròn đỏ chỉ vị trí người đã đo bằng RGB-D. Vòng tròn cam
nét đứt chỉ vị trí người ước tính và không được dùng để chỉ đường. Ô vuông
xanh chỉ vị trí robot khi quan sát. Hai mục dưới bản đồ ghi tọa độ X, Y theo
mét và báo riêng vị trí nào còn thiếu. Khi có cả hai điểm, khoảng cách là
đoạn thẳng giữa hai tọa độ trên mặt phẳng bản đồ. Khoảng cách cũng mang nhãn
ước tính nếu vị trí người là ước tính. Độ sâu camera và độ dài đường đi bộ
là các số đo riêng.

Khi phiên bản sự cố đang diễn ra thay đổi, trang đọc lại vị trí để nhận kết
quả đo bổ sung. Nếu hồ sơ đã xử lý có tọa độ nhưng phản hồi vị trí thiếu một
trong hai điểm, trang có thể tra tuyến đã lưu của chính sự cố đó. Chỉ sử dụng
nguyên cặp điểm RGB-D có bản đồ, thời điểm và tọa độ khớp với dữ liệu sẵn có.
Vị trí robot hiện tại không được dùng để bổ sung cho lịch sử.

Pi gửi ảnh sau khi tạo cảnh báo. Biểu tượng ảnh trong danh sách dựa trên
`sourceEvidenceRef`. Khi chi tiết của sự cố `AI_SUSPECTED_FALL` đang chọn có
tham chiếu khớp chính xác đường dẫn snapshot của sự cố đó, trang dùng phiên
Admin để đọc JPEG (tối đa 256 KiB). Nếu ảnh đến muộn, lần cập nhật chi tiết tiếp
theo sẽ nhận ra ảnh. Mỗi lần làm mới danh sách không tải lại cùng một ảnh.
Ảnh xem nhanh, cửa sổ phóng to và phần Bằng chứng dùng chung URL tạm trong bộ nhớ.
Trang thu hồi URL khi ẩn, đổi sự cố, mất quyền hoặc rời trang. Backend giới hạn
7 ngày từ khi nhận sự kiện. Hết hạn ảnh vẫn xem được kết quả xử lý.

Tab Đang diễn ra đặt ảnh cạnh camera xác minh. Ảnh tĩnh không mở khóa thao tác
xác nhận cần hỗ trợ. Tab Lịch sử đặt ảnh cạnh bản đồ và đọc vị trí từ sự kiện
phát hiện, kể cả khi chưa từng tìm được đường hỗ trợ. Trang không vẽ đường
trong lịch sử. Nếu lỗi tải vị trí, người xem có thể thử lại.
Tiến trình hiển thị những mốc có thời gian trong dữ liệu sự cố. Thời lượng tính
từ lúc ghi nhận đến khi xử lý xong, hoặc đến lúc đóng nếu thiếu thời điểm xử lý.
Các bằng chứng ảnh và video đính kèm khác vẫn được đọc riêng từ
`sourceEvidenceRef` và `resolutionEvidence`.

## Kiểm thử

```powershell
node --test tests/emergency-center.test.mjs tests/emergency-api.test.mjs tests/incident-camera.test.mjs tests/robot-camera.test.mjs tests/api-client.test.mjs tests/backend-contract.test.mjs
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5199 --strictPort
# Terminal khác
$env:TEST_BASE_URL = 'http://127.0.0.1:5199'
$env:CHROME_EXECUTABLE = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
node tests/emergency-center.browser.mjs
node tests/emergency-fall.browser.mjs
npm run build
```

Các browser test chặn API và giả lập LiveKit trong trình duyệt cô lập, không
gửi thao tác tới database hoặc robot thật. Bao phủ vòng đời SOS và té ngã,
camera đứng hình, preflight khi mất phiên, quyền người phụ trách, lịch sử gửi đúng
mã loại sự cố, bộ lọc ngày, vị trí người/robot, ghi chú bắt buộc và bố cục 390/1024/1440px.
Kiểm thử ảnh bao gồm gửi muộn, tải lại khi lỗi, phóng to, hết hạn, thu hồi
quyền và chuyển sự cố.
Ảnh kiểm tra nằm trong `.workstation-build/emergency-center/` và
`.workstation-build/emergency-fall/`.

Kiểm thử này chưa xác minh camera Pi, detector, MQTT, điều phối nhân viên hoặc
LiveKit thật. Để chạy thực tế, Pi phải báo sự kiện qua `/api/v1/pi/fall-events`
hoặc API checkpoint tuần tra, cùng phiên thiết bị và cấu hình media hợp lệ.
