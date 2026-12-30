# Phase 6 — Hiệu năng và độ tin cậy

## Bật thử nghiệm

Trong Cài đặt, mở **Đồng bộ và lịch sử · Thử nghiệm** và chọn **Bật trên trình duyệt này**. Lựa chọn có hiệu lực với trình duyệt hiện tại. Dữ liệu tra cứu vẫn tách riêng theo tài khoản.

| NEXT_PUBLIC_RELIABILITY_ROLLOUT | Cách hoạt động |
| --- | --- |
| Không đặt hoặc 0 | Người dùng tự bật trong Cài đặt. |
| Số nguyên 1–100 | Chọn theo tỷ lệ trình duyệt. Giá trị ngẫu nhiên 0–99 được lưu cục bộ. Lựa chọn bật hoặc tắt thủ công được ưu tiên. |
| off | Tắt cả nhóm thử nghiệm và công tắc. Dữ liệu đã lưu vẫn còn trên thiết bị. |

Đây là biến môi trường khi build. Mỗi lần đổi giá trị cần build lại. Gợi ý bắt đầu bằng nhóm tự nguyện, sau đó tăng dần khi kiểm tra đồng bộ và dữ liệu thành công. Tối ưu tìm kiếm, kiểm tra xung đột và cảnh báo mất mạng áp dụng chung.

## Kiểm tra đồng bộ

1. Dùng tài khoản thử riêng. Mở hai tab cùng tài khoản và bật thử nghiệm. Ghi lại số lượt học và lịch ôn.
2. Mở Learn & Practice khi còn mạng. Ngắt mạng trước khi kết thúc. Giữ tab mở. Bật lại mạng và kiểm tra chỉ có một kết quả cho cùng mã phiên. Kiểm tra số lượt ở tab còn lại.
3. Thử lại với Quiz. Kiểm tra Quick check không đổi ngày ôn. Kiểm tra Scheduled review chỉ cập nhật một lần.
4. Nếu mạng đã trở lại nhưng máy chủ vẫn lỗi, giữ tab và thử lưu thủ công. Nếu phiên đã đổi ở tab khác, tải lại trước khi tiếp tục.
5. Trình duyệt cần có mạng để tải ứng dụng và dữ liệu lần đầu. Phiên dở nằm ở trình duyệt hiện tại. Không xóa dữ liệu trình duyệt khi còn kết quả chưa lưu.

## Sao lưu

- **Sao lưu và khôi phục** giữ định dạng thư viện cũ, gồm lịch ôn và dữ liệu Grammar nếu có. Kiểm tra bản xem trước và đúng tài khoản trước khi xác nhận.
- **Tải lịch sử** tạo tệp JSON riêng tối đa 64 MB gồm kết quả từ vựng, chi tiết được hệ thống lưu và lỗi đã sửa hoặc chưa sửa. Tệp chứa thông tin cá nhân ở dạng văn bản. Giữ tệp ở nơi riêng tư.
- **Mở tệp lịch sử** kiểm tra cấu trúc và tài khoản. Xác nhận để nhập vào IndexedDB của trình duyệt hiện tại. Các bản ghi trùng mã được gộp, trạng thái đã sửa được giữ. Kho này chỉ dùng để xem lại, không tạo lượt ôn, XP hay thay đổi báo cáo trực tuyến.
- Để chuyển thiết bị, tải cả hai tệp và đăng nhập tài khoản gốc trên thiết bị đích. Kho cục bộ sẽ mất nếu xóa dữ liệu trình duyệt. Chỉ xóa kho sau khi đã kiểm tra bản xuất.

## Kiểm thử trước khi phát hành

Dùng cấu hình Supabase giả trong README và máy chủ thử nghiệm trên cổng 43197. Chạy npm test, npm run lint và npm run build. Chạy các tệp tests/content-browser.cjs, tests/learn-browser.cjs, tests/browser-smoke.cjs và tests/grammar-browser.cjs bằng Node 24. Dùng RUNS=3 hoặc lớn hơn để đo lặp lại. Mốc thời gian của browser-smoke bao gồm mở trang học, chọn ôn thủ công và chờ nút lật thẻ. Kết quả với dữ liệu mô phỏng phụ thuộc máy chạy và không đo độ trễ mạng thật.

Không có migration cho Phase 6. Có thể ngắt thử nghiệm bằng biến môi trường off hoặc quay lại bản trước. Giữ lại các bản sao lưu và bản nháp trên trình duyệt.
