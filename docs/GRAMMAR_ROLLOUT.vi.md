# Practice và Ngữ pháp

## Cách gộp Study và Quiz

Dùng một mục **Practice** với ba lựa chọn Flashcards, Vocabulary quiz và Grammar. Giữ đường dẫn, trạng thái và cách tính lịch riêng. Người học có thể tìm cả ba trong cùng một chỗ và vẫn mở thẻ trực tiếp từ Home hoặc Vocabulary.

| Điểm vào | Mục đích | Khi nào ghi tiến độ |
| --- | --- | --- |
| `/study` | Tự đánh giá từng thẻ | Sau mỗi lượt đánh giá, giữ hàng chờ và hoàn tác hiện có |
| `/quiz` | Kiểm tra từ vựng | Ghi cả bài một lần. Giữ các tham số ids, folder, source và format |
| `/quiz?subject=grammar` | Luyện theo chủ đề, bộ, câu đến hạn hoặc lỗi | Máy chủ giữ phiên, thứ tự lựa chọn, trạng thái gợi ý và câu đã nộp. Chấm theo phiên bản đề lúc bắt đầu |
| `/grammar/T03` | Đọc bài và mở cấu hình đã chọn T03 | Đánh dấu đọc riêng. Đọc không tăng XP |
| `/weak-words?subject=grammar` | Xem lỗi và câu đã đánh dấu | Cần tự trả lời đúng chính câu đó trong ngày sau để đóng lỗi |
| `/import?subject=grammar` | Xem mẫu, kiểm tra và nhập bộ bài | Chỉ người có quyền biên soạn được tạo nháp, xuất bản và lưu trữ bộ của mình |

Thẻ có thể trở lại trong một phiên. Bài kiểm tra cần giữ nguyên thứ tự, đáp án và kết quả ban đầu. Nếu dùng chung một hàng chờ, một câu làm lại rất dễ bị ghi như lượt ôn mới. Vì vậy hai cơ chế này vẫn độc lập. Ở bước tiếp theo có thể đo số người chuyển từ thẻ sang bài kiểm tra cùng phạm vi và số người hoàn tất cả hai trước khi cân nhắc gộp sâu hơn.

## Phạm vi bản thử

- Một bộ đã xuất bản hiển thị cho **mọi tài khoản đăng nhập trong cùng dự án**. Chưa phân lớp, mời học viên hay chia sẻ công khai. Mỗi tác giả có không gian ExerciseID riêng. Quyền biên soạn không bao gồm quyền xem câu trả lời của người khác.
- Cả 48 chủ đề thuộc 8 nhóm đều có lý thuyết tiếng Việt, ví dụ tiếng Anh kèm giải thích và lỗi thường gặp kèm cách sửa. Người học có thể đánh dấu đã đọc và lọc bài chưa đọc trước khi có bài tập.
- Mẫu tải từ Import có 4 câu trong Examples. Muốn thử, chép 4 dòng dữ liệu đó vào Exercises từ dòng 2. Chỉ trang Exercises được nhập. Mỗi lần nhập tối đa 5 MB và 1.000 câu. Dùng CSV UTF-8 nếu cần.
- Khi cập nhật, tải CSV có ID của bộ đã nhập. Giữ mã cho câu cần sửa. Kiểm tra từng xung đột rồi lưu nháp. Khi một mã nằm trong nhiều bộ, bản xuất bản mới nhất có hiệu lực ở tất cả các bộ. Lưu trữ một bản phát hành sẽ đưa bản còn hiệu lực trước đó trở lại nếu có. Câu đã dùng được giữ cho lịch sử. Lượt đang làm vẫn chấm theo đề cũ.
- Scheduled review cập nhật lịch khi hoàn tất. Quick check giữ ngày ôn. Retry chỉ chạy trong trình duyệt. Bản nháp câu đang gõ chưa nộp không được đồng bộ. Bài luyện cần mạng để lưu. Dữ liệu cá nhân được sao lưu về JSON v2. Khôi phục bổ sung lịch và kết quả vào chính tài khoản đã xuất trên cùng cơ sở dữ liệu, cần còn các phiên bản câu gốc. Không tự xuất bản lại nội dung hoặc cấp quyền từ JSON. Dùng CSV có ID để nhập lại nội dung bộ đề. Bản sao lưu từ vựng v1 vẫn đọc được.

## Phát hành

1. Dùng một dự án Supabase thử nghiệm đã có các migration từ vựng. Áp dụng [migration ngữ pháp](../supabase/migrations/20261228161632_grammar_classroom.sql) theo thứ tự của repo. Giữ schema `grammar` ngoài danh sách schema công khai. Trình duyệt dùng RPC qua schema `public`.
2. Sau khi xác nhận UUID tài khoản biên soạn trong Authentication, quản trị viên cơ sở dữ liệu chạy lệnh sau trong đúng dự án, thay chuỗi trong dấu nháy bằng UUID thật. Không đưa khóa quản trị vào ứng dụng.

```sql
insert into grammar.publishers(user_id)
values ('<UUID_TAI_KHOAN_BIEN_SOAN>'::uuid)
on conflict do nothing;
```

3. Build bản preview với biến môi trường của dự án thử và `NEXT_PUBLIC_GRAMMAR_ENABLED=true`. Dùng một tài khoản biên soạn và một tài khoản học viên. Thử bộ nháp, xuất bản, sửa đáp án giữa phiên, nộp lại, lưu trữ, khôi phục, thiết bị cảm ứng và tài khoản chỉ có từ vựng. Đối chiếu số ngày, XP và lịch từ vựng. Duyệt bản preview trước khi đưa lên production.
4. Theo dõi [báo cáo thử nghiệm 14 ngày](./grammar-pilot.sql) bằng tài khoản vận hành. Báo cáo chỉ trả số tổng hợp, có cỡ mẫu. Vì người nhập và người học là hai vai trò, chỉ số đầu đo số bộ đã xuất bản có ít nhất một câu được học viên khác nộp. Câu dùng chung có thể được tính ở nhiều bộ. Chỉ số ngày hôm sau đo lượt quay lại sau lần sai theo lịch. Tỷ lệ để trống khi chưa có mẫu.
5. Để quay lui giao diện, đặt `NEXT_PUBLIC_GRAMMAR_ENABLED=false` rồi build lại. Cờ này điều khiển giao diện, không thu hồi quyền truy cập máy chủ. Nếu cần ngừng truy cập, thu hồi quyền thực thi RPC ngữ pháp của authenticated trên máy chủ. Giữ các bảng và hàm từ vựng cũ.

## Kiểm tra cục bộ

Chạy `npm run typecheck`, `npm run lint`, `npm test -- --maxWorkers=4` và `npm run build`. Các bài kiểm thử cơ sở dữ liệu dùng PGlite. Để chạy kiểm thử trình duyệt, dùng Node 24 và Playwright với Chromium. Build riêng với `NEXT_PUBLIC_SUPABASE_URL=https://vm-test.supabase.co` và khóa công khai giả. Khởi động bản đó tại `http://127.0.0.1:43197`. Chạy `node tests/grammar-browser.cjs` và `node tests/browser-smoke.cjs`. Xác thực được mô phỏng. Bộ kiểm thử ngữ pháp chuyển RPC tới PostgreSQL cục bộ và chặn kết nối bên ngoài. Không dùng cấu hình thử để phát hành.
