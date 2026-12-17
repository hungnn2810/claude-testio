# Quét sâu: cách làm và kịch bản theo chức năng

Dùng cho mục 4 của skill testio (utest dùng chung). Chỉ làm khu vực nằm trong scope.

## Giới hạn (giữ nguyên khi quét sâu)

- Không đặt hàng, không thanh toán, không nhập mật khẩu hay thẻ, không giải CAPTCHA. Checkout dừng trước bước thanh toán.
- Chỉ gửi form đã được cho phép ở mục 3. Upload file cũng là gửi form; chỉ upload file giả do bạn tạo.
- Bỏ món khỏi giỏ của chính phiên ẩn danh là thao tác bình thường. Không xoá hay sửa dữ liệu có sẵn trong tài khoản thật.
- Đây là website thật: không lặp thao tác gửi hàng loạt, không thử tấn công bảo mật (chèn mã, dò tài khoản, sửa request) trừ khi scope yêu cầu rõ.

## Cách quét một chức năng

1. **Vẽ bản đồ trước.** Liệt kê màn hình, trạng thái (ví dụ giỏ trống, có hàng, hết hàng), đường đi giữa các trạng thái, ô nhập, và dữ liệu hiện ở nhiều nơi. Đi một lượt luồng đúng rồi chạy `net` để biết request nào nuôi chức năng đó.
2. **Viết test case** vào `test_cases` trước khi bấm, theo bảng kỹ thuật bên dưới và kịch bản của chức năng. Bỏ mục không áp dụng, thêm mục riêng của website.
3. **Chạy từng case**, sau mỗi thao tác xem `shot`, `log`, và `net` khi có dữ liệu thay đổi.
4. **Thấy một lỗi thì đào tiếp quanh nó**: cùng thành phần ở trang khác, giá trị lân cận, thiết bị khác trong Requested device.
5. **Đóng khu vực** khi mọi case đã là Pass, Fail hoặc Not run kèm lý do. Case Not run vì cần người (đăng nhập, email, máy thật) đưa vào `need_you`.

| Kỹ thuật | Thử gì |
|---|---|
| Biên | 0, 1, tối đa, tối đa + 1, âm, thập phân, rất dài, chỉ khoảng trắng, dấu tiếng nước ngoài, emoji |
| Chuyển trạng thái | Mọi đường đi, cả đường quay lại; làm, huỷ, làm lại |
| Gián đoạn | Back / Forward, `reload` giữa chừng, `dblclick` nút gửi, `rotate`, `offline on` rồi `off` |
| Mạng chậm | `slow 5000`: có báo đang xử lý không, bấm thêm lần nữa thì sao, kết quả cũ có đè kết quả mới |
| Request hỏng | `fail <đoạn url>`: có báo lỗi không, có kẹt vòng xoay, có báo thành công giả |
| Nhiều tab | `newtab`, đổi dữ liệu ở tab này, sang tab kia thao tác tiếp (`tab 0`) |
| Tổ hợp | Hai điều kiện cùng lúc: nhiều bộ lọc, mã giảm giá + đổi số lượng, đổi ngôn ngữ giữa luồng |

## Dấu hiệu là bug

Cần một căn cứ so sánh, không báo theo cảm giác:

- Hai nơi hiện khác nhau: danh sách, trang sản phẩm, giỏ, checkout, header.
- Phép tính sai: đơn giá x số lượng, giảm giá, thuế, phí, tổng.
- Màn hình khác dữ liệu server trả về (`body <số>`): server báo lỗi mà trang báo thành công, hoặc ngược lại.
- Trạng thái mất hoặc sống lại sai sau `reload`, Back, hoặc ở tab khác.
- Trang tự đặt ra quy tắc rồi không theo (ô ghi "tối đa 10" mà nhận 11).
- Nút bấm không có phản ứng, vòng xoay không dứt, lỗi console đi kèm hỏng chức năng.

## Kịch bản theo chức năng

**Tìm kiếm, lọc, sắp xếp**
- Từ khoá rỗng, không có kết quả, sai chính tả, ký tự đặc biệt; gõ từng ký tự bằng `type` để thử gợi ý, xoá nhanh rồi gõ từ khác.
- Số kết quả khớp số món thực tế qua các trang; không trùng, không sót khi phân trang.
- Lọc + sắp xếp + phân trang cùng lúc; bỏ từng bộ lọc; "xoá tất cả"; Back từ trang sản phẩm còn giữ bộ lọc không; mở lại bằng URL.

**Sản phẩm và cấu hình**
- Đổi từng biến thể (`select` hoặc bấm): giá, ảnh, tình trạng hàng, mã sản phẩm đổi theo.
- Chưa chọn biến thể mà bấm mua; tổ hợp không bán; đổi biến thể nhanh liên tiếp khi mạng chậm.

**Giỏ hàng**
- Thêm cùng món hai lần: gộp dòng hay tách; thêm hai biến thể khác nhau.
- Số lượng 0, âm, thập phân, quá tồn kho, gõ tay thay vì bấm +/-.
- Bỏ món cuối cùng; hoàn tác; giỏ trống hiện gì.
- Giỏ còn sau `reload`, sau khi đóng tab và mở tab mới; số trên biểu tượng giỏ khớp nội dung.
- Mã giảm giá: sai, hết hạn, chữ hoa / thường, khoảng trắng đầu cuối, nhập hai lần, giảm xong rồi bỏ món để tổng xuống dưới ngưỡng.
- Đăng nhập khi giỏ đang có hàng (người dùng tự đăng nhập): giỏ có mất hay nhân đôi.

**Checkout (dừng trước thanh toán)**
- Để trống từng ô bắt buộc; email, điện thoại, mã bưu chính sai định dạng; địa chỉ rất dài.
- Đổi quốc gia, vùng, cách giao hàng: phí, thuế, tổng cập nhật đúng.
- Back về giỏ sửa số lượng rồi quay lại: tổng và thông tin đã nhập.
- Vào thẳng URL bước sau khi chưa làm bước trước, hoặc khi giỏ trống.

**Tài khoản**
- Đăng nhập, đăng ký, quên mật khẩu: bạn chỉ thử ô trống và email sai định dạng; phần cần mật khẩu, mã OTP, email thì đưa vào `need_you`.
- Sau khi người dùng tự đăng nhập trong cửa sổ của phiên (đừng chạy `--headless`, đừng `reset`): hồ sơ, sổ địa chỉ, danh sách yêu thích, lịch sử đơn; đăng xuất rồi Back có còn thấy dữ liệu riêng không.

**Form nhiều bước, liên hệ, đặt lịch**
- Bỏ qua bước, quay lại, sửa giá trị làm đổi các bước sau.
- Ngày quá khứ, ngày không tồn tại, múi giờ; `dblclick` nút gửi.
- Upload: sai loại, rất lớn, rỗng, tên có dấu và khoảng trắng, chọn lại file khác.

**Giao diện tương tác**
- `hover` mở menu rồi rê sang mục con; dùng bàn phím (`press Tab`, `Enter`, `Escape`) trên popup.
- Carousel, tab, accordion, thanh kéo giá (`drag`); popup chồng popup; cuộn khi popup đang mở.

## Ghi nhận bug tìm bằng công cụ

Người dùng phải làm lại được bằng tay trên máy thật:

- `slow`, `offline`: ghi trong `steps` là bật mạng chậm / chế độ máy bay ở đúng thời điểm.
- Dòng `log` do chính `fail` / `offline` gây ra (WebKit ghi `Blocked by Web Inspector`, `internal error`) không phải lỗi của website.
- `fail`, `eval`: chỉ để thăm dò. Bug chỉ xảy ra khi dùng chúng thì không đưa vào `bugs`; ghi vào `note` của test case.
- Hộp thoại `confirm` / `prompt` mặc định bị bấm Cancel. Muốn đi tiếp thì `dialog accept` trước khi bấm, xong `dialog dismiss`. "Bấm không có gì xảy ra" thì xem `log` có dòng `dialog` không trước khi kết luận.
- `hover` trên điện thoại và `drag` bằng cảm ứng không giống máy thật: đưa vào `need_you`.
