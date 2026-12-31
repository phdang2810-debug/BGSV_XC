# BGSV XC Integration

[Mở bản demo](https://phdang2810-debug.github.io/BGSV_XC/) · [MPC4](https://phdang2810-debug.github.io/BGSV_XC/#mpc4) · [INT Team](https://phdang2810-debug.github.io/BGSV_XC/#team)

MPC4 hỗ trợ tích hợp mã nguồn, chạy GitHub Actions và sao chép kết quả qua Jenkins.
INT Team hiển thị lịch làm việc của nhóm. Machines quản lý việc đặt và trả máy.

**GitHub Pages chạy bản mô phỏng.** Mỗi trình duyệt lưu thay đổi riêng. Trang không đẩy mã nguồn, chạy job thật hoặc đồng bộ lịch giữa các thành viên.

## Chạy thử trên máy

Để xem demo và thử MPC4, bạn có thể mở thẳng GitHub Pages. Dùng localhost khi bạn muốn sửa mã, thử tích hợp Git trên kho mẫu hoặc làm việc khi đường truyền đến GitHub chậm. Dữ liệu trình duyệt trên GitHub Pages và localhost được lưu riêng.

Cần Git và Node.js từ 20.12 trở lên. Chạy tại thư mục gốc, không cần cài thêm thư viện cho máy chủ thử nghiệm.

```sh
node demo/dev.js
```

Mở [localhost:3000](http://127.0.0.1:3000), chọn **MPC4 → BYD** và nhập `TNR-101` để thử cả ba bước.
Dùng `TNR-102` để thử xử lý xung đột.

## Tìm mã nguồn

| Bạn muốn chỉnh gì? | Thư mục |
| --- | --- |
| Trang chủ, giao diện chung, điều hướng | [src/web](src/web/) |
| Từng chức năng, gồm [INT Team](src/widgets/team/), [Machines](src/widgets/machines/) và [Integration](src/widgets/integration/) | [src/widgets](src/widgets/) |
| Máy chủ, API và luồng xử lý | [src/server](src/server/) |
| Thành viên mặc định, máy và cấu hình mẫu | [config/config.sample.json](config/config.sample.json) |
| Bản demo trên GitHub Pages và dịch vụ giả lập | [demo/pages](demo/pages/), [demo/mock](demo/mock/), [demo/sample-repo](demo/sample-repo/) |
| Thiết lập hệ thống, Jenkins và quay video | [tools/setup](tools/setup/), [tools/jenkins](tools/jenkins/), [tools/clip](tools/clip/) |
| Kiểm thử tự động | [tests](tests/) |
| Quy trình GitHub Actions và Codespaces | [.github/workflows](.github/workflows/), [.devcontainer](.devcontainer/) |

## Tài liệu và triển khai

- [Hướng dẫn sử dụng và thêm chức năng](docs/GUIDE.md)
- [Cấu hình GitHub, Jira và Jenkins](docs/ADAPTING.md)
- [Kế hoạch chuyển sang hệ thống nội bộ](docs/MIGRATION.md)

Khi đẩy mã lên `main`, [quy trình Pages](.github/workflows/pages.yaml) chạy `demo/build.js` để xuất trang tĩnh.
Trang chứa sẵn giao diện và mã xử lý. Dữ liệu mô phỏng Git chỉ tải khi bấm **Check** hoặc chạy tích hợp lần đầu. Để kiểm thử và đóng gói bản Pages trên máy, dùng npm để cài esbuild theo phiên bản đã khóa.

```sh
npm ci --ignore-scripts
npm test
node demo/build.js _site
```

Thư mục đầu ra phải chưa tồn tại. Dùng máy chủ HTTP tĩnh với thư mục gốc là `_site` để xem thử.

Máy chủ thật dùng `npm start`. Đọc hướng dẫn trước khi kết nối dịch vụ thật vì ứng dụng chưa có chức năng đăng nhập.

Kho này công khai. Giữ token trong `.env`, cấu hình riêng trong `config/config.local.json` và dữ liệu chạy trong `data/` trên máy.
