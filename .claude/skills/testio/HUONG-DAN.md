# Hướng dẫn dùng skill testio

## Chuẩn bị (một lần)
- Edge đã đăng nhập Test IO, có extension Claude in Chrome.
- Node.js và Python.
- Cài thư viện (chạy tại `C:\sources\claude-testio`):
  ```powershell
  pip install openpyxl
  ```
  ```powershell
  npm install --prefix .claude/skills/testio playwright
  ```
  ```powershell
  npx --prefix .claude/skills/testio playwright install webkit chromium
  ```
  `webkit` dùng cho iPhone, iPad, Safari; `chromium` dùng cho Samsung, Google. Windows dùng Edge có sẵn trên máy. Phiên báo `Executable doesn't exist` thì chạy lại lệnh cuối.

## Bắt đầu một project

1. **Nhận chỗ trên Test IO.** Bạn tự bấm nhận lời mời. Xem hạn chót ngay: cycle có thể chỉ mở 24 giờ.
2. **Mở Claude Code** tại `C:\sources\claude-testio` và gõ:
   ```
   /testio https://tester.test.io/tests/<id>
   ```
3. **Đọc `tom-tat.md`** được gửi về: scope, ngoài scope, bug đã có, và mục **Requested device** (thiết bị bạn đăng ký; skill giả lập theo đúng mục này).
4. **Trả lời câu hỏi:** được gửi form nào. Site yêu cầu VPN hoặc proxy thì bật trên máy tính.
5. **Chờ quét.** Cửa sổ trình duyệt ẩn danh sẽ hiện lên, đừng bấm vào đó. Kết quả là `bugs.xlsx`.
6. **Tái hiện trên máy thật**, bug "Đã xác nhận" trước. Mở tab ẩn danh, làm đúng `steps`, chụp ảnh hoặc quay video.
7. **Báo kết quả:**
   ```
   /testio bug B001 tái hiện được trên iPhone 15, iOS 27, Safari
   ```
   Dùng mã ở cột "Mã": mã không đổi khi xuất lại, còn thứ tự dòng thì có thể đổi. Bạn cũng có thể điền thẳng vào Excel.
8. **Nộp bug**: tự nộp bằng report được viết sẵn, hoặc nhờ Claude nộp (xem "Nhờ Claude nộp" bên dưới). Nhớ tự "mark as read" khu vực thì mới nộp được.
9. **Bug bị từ chối** thì báo lại để thêm quy tắc vào skill:
   ```
   /testio bug <tên bug> bị từ chối
   ```

## Lệnh hay dùng

| Lệnh | Việc |
|---|---|
| `/testio <link>` | Làm từ đầu đến cuối |
| `/testio tóm tắt <link>` | Chỉ tóm tắt project |
| `/testio test projects/<thư-mục>/tom-tat.md` | Quét tiếp từ file tóm tắt (cycle còn mở) |
| `/testio test iPhone, khu vực Cart` | Chỉ quét phần bạn nêu, quét sâu theo `references/kich-ban.md` |
| `/testio repro <link>` | Liệt kê bug của tester khác đang mở để tái hiện, đánh dấu bug khớp máy của bạn |
| `/testio nộp B001` | Điền form bug của bạn, hỏi bạn rồi mới gửi |
| `/testio nộp R002` | Điền form kết quả tái hiện, hỏi bạn rồi mới gửi |

## Nhờ Claude nộp
1. Tái hiện trên máy thật trước.
2. Chép ảnh/video từ máy thật vào `projects/<thư-mục>/evidence/B001/` (đúng mã bug). Tổng trên 10 MB thì bạn phải tự kéo file vào form.
3. Gõ `/testio nộp B001, tái hiện được trên iPad Air, iPadOS 26.2, Safari`.
4. Claude điền form và chép lại toàn bộ nội dung. Đọc kỹ rồi mới trả lời đồng ý: gửi rồi thì có thể không sửa được.

Lưu ý: chưa kiểm tra được điều khoản Test IO về việc dùng công cụ tự động để nộp. Xem https://test.io/policies-testers trước lần dùng đầu tiên.

## File của mỗi project
Nằm trong `projects/<id>_<ngày>/`: `tom-tat.md`, `findings.json`, `bugs.xlsx`, `shots/`, và `repro.json`, `repro.xlsx` nếu bạn chạy lệnh repro.
Đây là thông tin mật của Test IO và khách hàng: chỉ giữ trên máy.

## Điền vào Excel
- Những cột được giữ khi xuất lại: "Kết quả máy thật" / "Kết quả của bạn", thiết bị, "Ghi chú của bạn", "Đã nộp (lúc, link)", và "Kết quả của bạn" ở sheet "Cần bạn làm". Sửa ở cột khác sẽ bị ghi đè.
- Lưu và đóng Excel trước khi nhờ Claude xuất lại.
- File `bugs-truoc-....xlsx` hoặc `repro-truoc-....xlsx` là bản cũ được giữ lại khi có xung đột hoặc có bug bị bỏ khỏi danh sách mà bạn đã điền.

## Lưu ý
- iPhone/iPad chỉ là giả lập, phải tái hiện trên máy thật trước khi nộp.
- Claude không đặt hàng, không nhập mật khẩu hay thanh toán, không giải CAPTCHA. Claude chỉ nộp bug khi bạn bảo và đồng ý từng mục.
