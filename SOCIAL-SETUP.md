# Instagram + Threads — Đảo Bánh Quy

## Cách chạy
- `fbpost\run-personal-profile-3-posts.bat`: đăng Facebook Page trước, sau đó đăng cùng bài lên Instagram + Threads.
- `fbpost\run-social-post.bat`: retry riêng Instagram/Threads của bài Facebook Page gần nhất; nền tảng đã đăng sẽ được skip.

## Cấu hình
Copy `.env.example` thành `.env`, sau đó điền:
- `INSTAGRAM_USER_ID`, `INSTAGRAM_ACCESS_TOKEN`
- `THREADS_ACCESS_TOKEN`
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`

`SHARED_MEDIA_CACHE_PATH` mặc định trỏ tới `C:\\Users\\ADMIN\\OneDrive\\Desktop\\autopost\\cloudinary-cache.csv`, cùng file cache với project Cung Hỷ. Nếu file cache nằm ở vị trí khác, sửa đường dẫn này trong `.env`.

## Ảnh
Nguồn ảnh lấy từ `imageFolder` của campaign hiện tại trong `fbpost/campaigns/<campaign>.json`. Chỉ ảnh của bài Facebook Page vừa đăng được chuyển sang social. Ảnh được upload Cloudinary theo SHA-256; nếu đã có trong cache chung thì dùng lại link, không upload lại.

## Nội dung
Instagram/Threads dùng phần tiếng Việt, hashtag tiếng Việt và giữ nguyên footer Đảo Bánh Quy (điện thoại, Zalo, địa chỉ). Caption Facebook song ngữ không bị sửa. Threads tự rút gọn phần nội dung nếu vượt giới hạn nhưng giữ footer; nếu footer không vừa giới hạn thì dừng và báo lỗi, không tự cắt địa chỉ/số điện thoại.

## An toàn chống đăng trùng
Trạng thái social được lưu riêng trong `fbpost/data/social-posting-state.json`, khóa theo campaign + timestamp của bài Facebook Page vừa đăng. Khi retry, chỉ nền tảng chưa xác nhận đăng thành công mới được chạy lại.


### Threads Topic Tag tự động

Publisher tự chọn một `topic_tag` theo caption (ví dụ `Quatet`, `FortuneCookies`,
`DecoratedCookies`, `BanhQuyHandmade`, `QuaTang`, `BanhQuy`) và gửi trên
container CAROUSEL gốc. Mỗi bài chỉ có một Topic Tag. Nếu muốn cố định một tag
cho campaign, thêm `"topicTag": "Quatet"` trong cấu hình
`campaigns.<campaign>.threads`; cấu hình này sẽ được ưu tiên hơn tự nhận diện.
