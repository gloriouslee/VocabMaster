# Đánh giá trải nghiệm LinguaDesk

Ngày 29/12/2026 · Đánh giá kỹ thuật trên Chrome với dữ liệu thử nghiệm.

## Kết luận

Việc bắt đầu phiên học, tìm nội dung và hiểu tác động của chế độ kiểm tra là ba thao tác ưu tiên. Bản cập nhật giữ nguyên cách tính điểm và lịch ôn. Người học có thể đổi ngôn ngữ ngay khi đăng nhập và dùng lại lựa chọn trên cùng thiết bị.

| Mức ưu tiên | Vấn đề quan sát được | Thay đổi |
| --- | --- | --- |
| Cao | Nút học thử khó đọc trên nền tối. Màu của bộ đếm thư viện và nút tải Excel thiếu tương phản. | Dùng nền theo giao diện cho nút học thử, tăng tương phản hai vị trí còn lại. |
| Cao | Dòng tìm toàn thư viện nằm ngoài các lựa chọn có thể điều khiển bằng phím mũi tên. | Đưa dòng này vào danh sách, đồng bộ mục đang chọn với trình đọc màn hình và cuộn đến mục khi di chuyển. Thêm liên kết bỏ qua điều hướng. |
| Cao | Ở 768 px, thanh bên chiếm 256 px và phím tắt che một phần gợi ý tìm kiếm. | Dưới 1024 px dùng thanh điều hướng dưới và menu mở rộng. Chừa khoảng trống cho phím tắt. |
| Vừa | Tiêu đề và nút sửa mục tiêu quá sát ở 320 px. Số ngày học lặp lại và thẻ phiên học hiển thị cả nhóm có 0 từ. | Rút gọn thông tin, giữ số ngày ở thanh trên, đưa thời lượng và hành động chính gần nhau. |
| Vừa | Người học phải đăng nhập mới chọn được tiếng Việt. Một số lựa chọn ảnh hưởng lịch ôn vẫn hiển thị tiếng Anh. | Thêm chuyển ngôn ngữ ở trang đăng nhập, Việt hóa thẻ học thử, phần thưởng, danh mục ngữ pháp và các lựa chọn chính khi tạo bài kiểm tra. |
| Vừa | Chỉ xóa được tất cả bộ lọc ngữ pháp cùng lúc khi không còn kết quả. | Hiện số kết quả, cho phép xóa bất cứ lúc nào và trả con trỏ về ô tìm kiếm. |

## Kiểm chứng

- Kiểm tra trang chủ, đăng nhập, thư viện, học, kiểm tra, ngữ pháp, lỗi sai, nhập từ, khám phá và cài đặt ở chiều rộng 320, 375, 768 và 1280 px. Kiểm tra chiều rộng tài liệu và xem ảnh các màn hình chính.
- Dùng axe với nhóm quy tắc WCAG 2.0/2.1 A và AA ở 320 px nền tối và 1280 px nền sáng. Đây là kiểm tra tự động trên các trạng thái mẫu.
- Thử Ctrl+K, mũi tên, Enter, Escape và xóa bộ lọc. Chạy các kịch bản trình duyệt của dự án với API mô phỏng và cơ sở dữ liệu thử nghiệm, bao gồm khôi phục tài khoản, tiếp tục phiên, ngoại tuyến, bài tập ngữ pháp và kiểm tra nhanh.
- Kiểm tra riêng luồng đổi ngôn ngữ, tải lại trang, mở thẻ mẫu, xem nghĩa và chuyển giữa các biểu mẫu tài khoản.

## Việc còn lại

Một số phần nâng cao, lịch sử kiểm tra, thông báo máy chủ và nội dung bên trong bài học còn tiếng Anh. Nên kiểm tra tiếp với VoiceOver, TalkBack và bàn phím ảo trên điện thoại thật. Cần quan sát người học thực tế để biết tỷ lệ bắt đầu và hoàn thành phiên có tăng hay không.
