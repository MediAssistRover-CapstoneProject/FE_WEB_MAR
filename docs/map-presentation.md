# Chỉnh giao diện bản đồ trong admin

Mở **Bản đồ → Thư viện bản đồ → Chỉnh giao diện map**, hoặc tab **Chỉnh giao diện** sau khi chọn map đã quét. Đường dẫn: `/admin/map?mapId=<UUID>&stage=presentation`.

Map LiDAR thật được tải làm ảnh nền. Kéo để vẽ phòng. Với đa giác và tường, bấm lần lượt các đỉnh. Với ký hiệu, bấm vào vị trí cần đặt. Chọn đối tượng để kéo, sửa từng đỉnh, tên, màu, kích thước chữ, thứ tự lớp hoặc gắn endpoint có thật thuộc map. Có hoàn tác/làm lại, phóng to, vừa khung và công cụ kéo bản đồ. Thanh độ mờ giúp đối chiếu với ảnh thô. Bật **Xem bản đẹp** để ẩn nền thô và kiểm tra phần đã vẽ.

**Bắt dính** giúp đặt đỉnh mới theo góc, cạnh hoặc đường gióng của phòng và tường đã vẽ. Khi thu phóng bản đồ, khoảng bắt dính tính bằng pixel trên màn hình. Giữ **Alt** để vẽ tự do hoặc **Shift** để khóa đoạn vẽ theo trục ngang hoặc dọc của màn hình, kể cả khi xoay bản đồ.

**Nối tường liên tục:** chọn **Tường (W)**, bấm điểm đầu rồi bấm lần lượt các góc tiếp theo. Di chuyển chuột để xem trước đoạn sắp vẽ. Mỗi đoạn được thêm ngay vào bản nháp và là một bước hoàn tác riêng; công cụ vẫn giữ điểm cuối để nối tiếp. **Enter** hoặc **Kết thúc tường** kết thúc chuỗi, **Esc** thoát công cụ. Kết thúc/thoát giữ các đoạn đã vẽ; chỉ điểm xem trước chưa đặt được bỏ đi. Tường vẫn chỉ được ghi vào BE khi bấm **Lưu nháp** hoặc **Áp dụng bản đồ**.

Thanh công cụ nằm ngang trên canvas. Bảng thuộc tính bên phải hiển thị tọa độ và kích thước trong **Tùy chỉnh nâng cao**. Phòng có nền nhạt và viền mảnh. Khi chọn một phòng, nền và viền đậm hơn. Khi kéo vẽ, vùng xem trước có nền 10% và viền đứt. Phòng mới được đặt tên Phòng 01, 02… và có màu giúp phân biệt với các phòng gần đó. Bản nhân đôi cũng có màu riêng. Đổi **Màu phòng** để cập nhật chấm màu trong danh sách đối tượng. Phòng cũ dùng màu xanh mặc định được gán màu theo mã đối tượng. Khi lưu nháp hoặc xuất bản, màu hiển thị được lưu vào trường `color`.

**Căn hướng map:** thanh **Xoay map** cho nhập góc, kéo thanh trượt, xoay từng 1°/90° và **Về 0°**. Bật **Lưới căn** để đối chiếu ngang/dọc. Với bản quét nghiêng, chọn **Căn theo tường**, rồi bấm hai điểm cách xa nhau trên cùng một đoạn tường thẳng; giao diện xoay về trục ngang/dọc gần nhất. Đây là căn theo hai điểm người dùng chọn, chưa tự nhận diện tường từ ảnh.

Ảnh quét, phòng, tường, điểm đích và nét đang vẽ cùng xoay quanh tâm map. Tên nằm ngang để dễ đọc. Phòng mới được vẽ thẳng theo màn hình rồi quy đổi về tọa độ local gốc. Zoom, kéo và **Vừa khung** sử dụng phạm vi sau xoay. Có thể hoàn tác hoặc làm lại góc xoay. Mỗi lần kéo thanh trượt là một bước hoàn tác.

**Lưu nháp** lưu góc trong dữ liệu trình bày, mở lại giữ đúng góc. **Áp dụng bản đồ** xuất bản cả góc đã căn, kể cả khi chưa vẽ thêm đối tượng; khi đó Xem trước vẫn hiện ảnh quét. Góc mới trong bản nháp không làm đổi snapshot đã xuất bản. Không đổi ảnh PGM/YAML, origin/yaw, độ phân giải hay tọa độ dẫn đường của robot.

Với bản đã áp dụng góc xoay, **Về 0° → Áp dụng bản đồ** đưa bản xuất bản về hướng gốc, kể cả khi không có đối tượng. Bản mới trống ở góc 0° vẫn chưa cần xuất bản. Khi nhập góc, Enter áp dụng giá trị; Ctrl+S lưu cả góc vừa nhập.

Cuộn chuột để zoom tại con trỏ hoặc giữ **Space + kéo** để di chuyển map. Dùng **V** để chọn, **H** để kéo map, **R** để vẽ phòng, **P** để vẽ đa giác, **W** để vẽ tường và **L** để đặt ký hiệu. **Ctrl+S** lưu nháp, **Ctrl+Z / Ctrl+Shift+Z** hoàn tác/làm lại, **Delete** xóa đối tượng đang chọn. Phím vẽ không kích hoạt khi đang nhập tên hoặc tọa độ. Có nút nhân bản, ẩn/hiện điểm đích và mở rộng vùng vẽ.

**Điểm đích:** chỉ hiện để đối chiếu vị trí khi chỉnh sửa. **Xem trước** luôn ẩn các chấm endpoint, kể cả điểm đã gắn với phòng/ký hiệu; tùy chọn **Điểm đích** được bỏ chọn và khóa trong chế độ này. Khi thoát xem trước, tùy chọn trở về trạng thái trước đó. Việc ẩn/hiện không thay đổi tọa độ hoặc liên kết endpoint.

Đây là công cụ vẽ/chỉnh lớp trình bày trên map đã quét, chưa tự nhận diện phòng/tường từ ảnh LiDAR. Không xóa vật cản hoặc thay đổi ảnh PGM/YAML điều hướng. Nếu ẩn map thô, những phần chưa vẽ lại sẽ chưa xuất hiện trong bản đẹp.

**Lưu nháp** lưu dữ liệu vào BE. **Áp dụng bản đồ** tạo snapshot đã xuất bản. Chỉnh/lưu nháp tiếp không thay đổi snapshot đó; **Ngừng xuất bản** chỉ gỡ snapshot, giữ bản nháp. Chưa thay đổi app staff trong phạm vi này.

## API

Tất cả nằm dưới `/api/v1/maps/{mapId}/presentation`:

| Method | Đường dẫn | Quyền / dữ liệu |
|---|---|---|
| GET | `/` | ADMIN; source, revision, draft, published, publishedRevision, publishedAt, sourceChanged |
| PUT | `/` | ADMIN; `{ expectedRevision, sourceAssetHash, document }` |
| POST | `/publish` | ADMIN; `{ expectedRevision }` |
| POST | `/unpublish` | ADMIN; `{ expectedRevision }` |
| GET | `/published` | ADMIN/STAFF; chỉ snapshot đã xuất bản, không có draft; chưa có → 404, map gốc thay đổi → 409 |

`document` có `schemaVersion: 1`, `backgroundColor` dạng `#RRGGBB`, `features` (tối đa 500). Mỗi feature có `id`, `type` (`ROOM`, `CORRIDOR`, `WALL`, `DOOR`, `LABEL`, `LANDMARK`), `label`, `color`, `points: [{x,y}]`, `lineWidthM`, `fontSizeM`, `endpointId` hoặc null.

Trình chỉnh sửa và bản đồ đã áp dụng bỏ qua các đối tượng `DOOR` và `CORRIDOR` trong bản vẽ cũ. Phòng, ký hiệu, vùng vận hành và điểm đích được hiển thị theo loại đối tượng, kể cả khi tên có chữ “Cửa” hoặc “Hành lang”.

`rotationDegrees` là góc hiển thị theo chiều kim đồng hồ trong SVG, giới hạn −180…180°. Trường thiếu/null ở bản vẽ cũ mặc định 0°. Đây là metadata trình bày, không cộng vào `source.originYawRad`. Lưu trong JSON hiện có, không cần migration bảng. Cần triển khai BE có DTO `rotationDegrees` cùng FE; nếu BE cũ bỏ góc khi lưu, FE báo lỗi và giữ bản chỉnh chưa lưu để thử lại sau khi cập nhật BE.

Điểm của bản vẽ dùng **mét trong lưới local**: gốc góc trái dưới, X sang phải, Y lên trên, trước phép quay/dịch chuyển của map. Source lấy từ YAML/PGM đã xác minh, giữ độ chính xác gốc. Quy đổi sang hệ tọa độ ROS: `world = origin + rotation(originYawRad) * local`. Ảnh SVG dùng `svgY = heightM - localY`. Endpoint giữ nguyên tọa độ thế giới và được chuyển về local khi vẽ.

BE kiểm tra phạm vi, số đỉnh, diện tích, mã trùng và endpoint cùng map/active/accessibile. Khóa ghi theo map và kiểm tra `expectedRevision` để ngăn hai phiên ghi đè nhau. Bản vẽ gắn hash tài sản gốc; map thay đổi hash thì không được áp dụng/đọc snapshot cũ.

## Chạy và kiểm tra

Khởi động BE để Flyway áp dụng `V53__map_presentation.sql` (bảng `MapPresentation`). Cần cấu hình truy cập tài sản map hiện có để lấy được ảnh PNG và metadata. FE dùng `VITE_API_BASE_URL` hoặc proxy như cấu hình hiện tại.

- BE: `mvn -Dmaven.test.skip=false -Dtest=MapPresentationServiceTest,MapPresentationAuthorizationTest test`
- FE model: `node --test tests/map-presentation.test.mjs`
- FE rotation: `node --test tests/map-presentation-view.test.mjs`
- FE hỗ trợ vẽ: `node --test tests/map-drawing-assist.test.mjs`
- Trình duyệt: chạy Vite, rồi `node tests/map-presentation.browser.mjs` (API fixture, không ghi dữ liệu thật).
- Trình duyệt căn hướng: `node tests/map-rotation.browser.mjs`; mặc định Vite 5175 hoặc biến `MAP_TEST_URL`. Bao phủ căn theo tường, vẽ/kéo sau xoay, lưu/xuất bản, zoom và 390/1024/1600px.
- Chạy `node tests/map-door.browser.mjs` để kiểm tra bản đồ cũ chứa cửa và hành lang trong trình chỉnh sửa, khi lưu và khi áp dụng. Dùng Vite ở cổng 5175 hoặc đặt biến `MAP_TEST_URL`.
- Chạy `node tests/map-drawing-assist.browser.mjs` với cùng địa chỉ Vite để kiểm tra bắt dính, vẽ tường sau khi xoay hoặc kéo bản đồ, hoàn tác, xuất bản và hiển thị trên điện thoại.
- Chạy `node tests/map-drawing-assist.browser.mjs` với Vite ở cổng 5175 hoặc qua biến `MAP_TEST_URL`. Kiểm thử dùng API giả lập để kiểm tra bắt dính, vẽ tường sau khi xoay hoặc kéo bản đồ, hoàn tác, chỉnh cửa đã lưu, xuất bản và hiển thị trên điện thoại.

Kiểm thử BE bao gồm snapshot/nháp độc lập, revision, hash map cũ, endpoint khác map, hình vượt biên, validation và quyền ADMIN/STAFF. Kiểm thử trình duyệt bao gồm vẽ trên map thô, lưu/mở lại, hoàn tác, xuất bản, zoom và xử lý xung đột.
