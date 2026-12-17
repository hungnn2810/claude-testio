# Hướng dẫn dùng skill utest

**Rủi ro:** điều khoản uTest cấm đưa thông tin mật của test cycle vào công cụ AI. Dùng skill này có thể bị loại khỏi uTest, và có thể vi phạm NDA bạn đã ký. Xem https://www.utest.com/terms-and-conditions

## Chuẩn bị
Giống skill testio, xem `.claude/skills/testio/HUONG-DAN.md`. Edge cần đăng nhập `platform.utest.com`.

## Lệnh

| Lệnh | Việc |
|---|---|
| `/utest <link>` | Làm từ đầu đến cuối |
| `/utest tóm tắt <link>` | Chỉ tóm tắt cycle |
| `/utest repro <link>` | Liệt kê bug cần tái hiện |
| `/utest bug B001 tái hiện được trên <thiết bị, HĐH, trình duyệt>` | Ghi kết quả, viết report để dán |
| `/utest nộp B001` | Điền form, hỏi bạn rồi mới gửi |

## Cách làm
1. Tự bấm nhận cycle và test case trên uTest.
2. Gõ `/utest <link cycle>`.
3. Đọc `tom-tat.md`, trả lời câu hỏi về thiết bị và form được gửi.
4. Nhận `bugs.xlsx`. Sheet "Cần bạn làm" có test case phải chạy trên máy thật.
5. Tái hiện trên máy thật, chép ảnh/video/log vào `projects/<thư-mục>/evidence/B001/`.
6. Tự nộp, hoặc bảo Claude nộp.

Dữ liệu nằm trong `projects/utest-<id>_<ngày>/`, chỉ giữ trên máy.
