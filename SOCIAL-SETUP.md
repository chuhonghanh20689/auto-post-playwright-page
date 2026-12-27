# Instagram + Threads — Đảo Bánh Quy (Playwright)

## Chạy lần đầu
1. Cài dependencies nếu máy chưa có: `npm install`.
2. Copy `.env.example` thành `.env`.
3. Chạy `fbpost\\login-instagram.bat`, đăng nhập đúng tài khoản Instagram Đảo Bánh Quy, quay lại terminal nhấn ENTER để lưu profile.
4. Chạy `fbpost\\login-threads.bat`, đăng nhập đúng tài khoản Threads Đảo Bánh Quy, quay lại terminal nhấn ENTER.
5. Sau khi hai profile được lưu, chạy `fbpost\\run-social-post.bat` để đăng Instagram + Threads.

Có thể chạy riêng `run-instagram-post.bat` hoặc `run-threads-post.bat` để test/retry một nền tảng. Chạy riêng sẽ bỏ qua trạng thái cũ và thực hiện đăng mới; chỉ chạy `run-social-post.bat` (both) mới dùng state để tránh đăng trùng.

## Luồng đăng
- Facebook Page workflow hiện tại giữ nguyên, không sửa.
- Social lấy caption tiếng Việt, hashtag tiếng Việt và footer liên hệ từ `social-current-post.json`.
- Ảnh được chọn ngẫu nhiên trực tiếp từ `imageFolder` của campaign hiện tại, không cần Cloudinary, không gọi Meta Graph API.
- Instagram upload ảnh local qua giao diện web, đi qua Crop → Edit → caption → Share. Chỉ ghi nhận `posted` khi Instagram hiển thị xác nhận đã chia sẻ; tìm permalink là bước phụ, không làm đăng thành `failed`.
- Threads mở composer, tìm Community bằng tối đa 5 từ khóa phổ thông; nếu có kết quả thì chọn ngẫu nhiên một Community, nếu không có thì đăng không gắn Community. Sau đó điền caption/ảnh và bấm Post. Chỉ ghi nhận thành công sau khi composer đóng và không thấy lỗi.
- Nếu giao diện lỗi, cửa sổ browser được giữ mở và lưu screenshot trong `fbpost/logs`.

## Cấu hình tài khoản
- Hai profile browser tách riêng: `fbpost\\.browser-profile-instagram` và `fbpost\\.browser-profile-threads`.
- `INSTAGRAM_USERNAME` trong `.env` là tùy chọn nhưng nên điền handle chính xác để xác minh không đăng nhầm tài khoản.
- Không cần `INSTAGRAM_USER_ID`, `INSTAGRAM_ACCESS_TOKEN`, `THREADS_ACCESS_TOKEN` hoặc Cloudinary để đăng Instagram/Threads bằng Playwright. Có thể giữ các biến cũ trong `.env`; code Playwright không sử dụng chúng.

## Chống đăng trùng
- `social-posting-state.json` lưu trạng thái riêng Instagram/Threads theo batch Đảo Bánh Quy.
- Chạy chung `both`: nền tảng đã có trạng thái `posted` hợp lệ sẽ được bỏ qua.
- Chạy riêng `instagram` hoặc `threads`: bỏ qua trạng thái cũ, mở GUI và đăng mới. Cẩn thận không chạy riêng nếu bài đã đăng vì có thể tạo bài trùng.
- Không xóa `.browser-profile-*`, `social-posting-state.json` hoặc `social-current-post.json` khi chưa sao lưu.
