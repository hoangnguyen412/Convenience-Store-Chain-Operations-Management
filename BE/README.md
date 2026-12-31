# Phase 1 · PostgreSQL, dữ liệu và đăng nhập

Dùng Node.js 24 và PowerShell từ thư mục gốc repo. Với máy hiện tại đã cài thư viện và tạo `BE/.env`, bắt đầu ở bước 2.

## 1. Chuẩn bị cho bản clone mới

```powershell
npm.cmd --prefix BE ci
npm.cmd --prefix FE ci
npm.cmd --prefix BE run setup
```

Lệnh setup tạo `BE/.env` một lần, gồm JWT secret và mật khẩu ngẫu nhiên theo vai trò. Giữ bản cấu hình riêng cho mỗi môi trường. Nếu dùng lại database, giữ mật khẩu đã tạo ban đầu. Seed chạy lại sẽ giữ nguyên mật khẩu cũ.

## 2. Điền kết nối Supabase

Tạo project trống trong tài khoản cá nhân. Vào **Connect → Session pooler**, sao chép URI PostgreSQL cổng 5432 vào `DATABASE_URL` trong `BE/.env`. Thay phần giữ chỗ mật khẩu bằng mật khẩu database đã mã hóa URL. Giữ nguyên username dạng `postgres.<project-ref>` và hostname do dashboard cung cấp.

```dotenv
DATABASE_URL=postgresql://postgres.PROJECT_REF:PASSWORD_ENCODED@POOLER_HOST:5432/postgres
```

API dùng `pg` qua TLS có kiểm tra chứng chỉ. Nếu cần CA riêng cho direct connection, đặt `DATABASE_CA_FILE` thành đường dẫn tuyệt đối tới CA tin cậy của project. Giữ khóa và URL database ở backend. Dùng cùng hostname `localhost` cho cả FE và BE khi chạy local.

Backend dùng [Supabase Root 2021 CA](https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt) trong `BE/data/prod-ca-2021.crt` cho các máy chủ Supabase. Nếu gặp `28P01`, kiểm tra lại username và mật khẩu database của đúng project trong URI. Mã hóa URL phần mật khẩu một lần.

## 3. Khởi tạo và chạy

Terminal 1 tại thư mục gốc

```powershell
npm.cmd --prefix BE run db:setup
npm.cmd --prefix BE start
```

Terminal 2 tại thư mục gốc

```powershell
Invoke-RestMethod http://localhost:3001/api/health/db
npm.cmd --prefix FE run dev
```

Kết quả mong đợi là `status=OK`, `bad_totals=0` và `bad_stock=0`. Mở [giao diện](http://localhost:5173). Trong Supabase Table Editor chọn schema **retail**. Express quản lý tài khoản ứng dụng bằng bcrypt và JWT, nên xem bảng `retail.users` để kiểm tra người dùng. Giữ schema retail riêng tư ngoài danh sách Data API.

| Email | Mật khẩu trong BE/.env | Phạm vi |
|---|---|---|
| admin@example.test | SEED_ADMIN_PASSWORD | Toàn chuỗi |
| manager1@example.test đến manager5@example.test | SEED_MANAGER_PASSWORD | Từng chi nhánh tương ứng |
| staff1@example.test | SEED_STAFF_PASSWORD | POS, xem tồn tại Riverside |

Đây là tài khoản thử nghiệm. Các manager dùng chung mật khẩu khởi tạo theo vai trò. Đổi mật khẩu riêng trước khi dùng tài khoản thật. `POST /api/auth/login` nhận email và password. `GET /api/auth/me` dùng Bearer token 15 phút. `POST /api/auth/refresh` gửi cookie HttpOnly có thời hạn 7 ngày và xoay token. `POST /api/auth/logout` thu hồi phiên. `PATCH /api/auth/password` nhận currentPassword, newPassword và thu hồi các phiên của tài khoản. Gửi JSON, dùng `{}` cho refresh và logout. Khi triển khai HTTPS, đặt `NODE_ENV=production`, cấu hình `CLIENT_URL` và dùng FE cùng site với API để cookie SameSite hoạt động.

## 4. Dữ liệu và vận hành

Tên nhân viên, địa chỉ, quy cách và giá bán là dữ liệu minh họa cho TP.HCM. Email liên hệ của nhân viên tách riêng với email đăng nhập. Mỗi quy cách bán lẻ hoặc đóng lốc có SKU và tồn kho độc lập. Hình minh họa dùng chung cho các biến thể trong cùng dòng sản phẩm.

Trên database mới, dùng `db:setup`. Lệnh này giữ nguyên bộ dữ liệu nếu đã khởi tạo. Riêng bản mẫu gốc kết thúc ngày 30/12/2026 có thể chuyển bằng `npm.cmd --prefix BE run db:localize`. Dừng bán hàng trước khi chạy. Lệnh kiểm tra dấu vân tay của 9 bảng và dừng nếu khác mẫu. Bản sao các bảng bị thay đổi và tên tài khoản được lưu tại `.local-backups/` ngoài Git, không chứa mật khẩu và phiên. Đây là bản sao dữ liệu nghiệp vụ, không phải bản sao toàn bộ hệ thống. Lệnh thay lịch sử đơn, chi tiết đơn, tồn và biến động kho mô phỏng trong một giao dịch. Tài khoản và thông tin đăng nhập được giữ nguyên.

`db:setup` thực hiện migration, seed và đối soát trong một transaction. Chạy lại giữ dữ liệu. `db:migrate` chỉ áp dụng thay đổi schema, `db:status` liệt kê version, `db:seed` tạo mẫu, `db:verify` đối soát số tiền và tồn. Dùng `npm.cmd --prefix BE run <tên-lệnh>`. Thêm migration mới vào `db/migrations/004_*.sql` theo thứ tự, giữ nguyên các migration đã áp dụng bao gồm `schema.sql`.

Dữ liệu giả lập gồm 5 cửa hàng, 18 danh mục, 400 SKU, 30 nhân viên, 7 tài khoản và 365 ngày bán hàng đến hết hôm qua theo giờ Việt Nam. Đặt `SEED_END_DATE=YYYY-MM-DD` trước lần seed đầu để cố định khoảng thời gian. Công thức dùng lưu lượng theo cửa hàng, cuối tuần, khung giờ và nhóm sản phẩm phổ biến. Lượng nhập mỗi tuần được dựng từ lượng bán mô phỏng. Khi đánh giá dự báo, tránh dùng lượng nhập này làm đặc trưng dự báo.

Trên DB trống khác, `npm.cmd --prefix BE run db:setup -- --small` tạo 2 cửa hàng, 20 SKU và 7 ngày bán. Chạy test tích hợp với PostgreSQL cục bộ trống có tên kết thúc bằng `_test`. Test ghi dữ liệu vào DB đó và từ chối chạy nếu schema retail đã tồn tại.

```powershell
$env:TEST_DATABASE_URL='postgresql://USER:PASSWORD@127.0.0.1:5432/retail_test'
npm.cmd --prefix BE test
```

## Sơ đồ và từ điển bảng

```mermaid
erDiagram
  roles ||--o{ users : grants
  stores o|--o{ users : scopes
  users ||--o{ sessions : opens
  users o|--o{ audit_logs : performs
  users o|--o| employees : links
  stores ||--o{ employees : employs
  categories ||--o{ products : groups
  products ||--o{ inventory : tracks
  stores ||--o{ inventory : stocks
  inventory ||--o{ stock_movements : records
  users ||--o{ stock_movements : posts
  stores ||--o{ orders : sells
  users ||--o{ orders : creates
  orders ||--|{ order_items : contains
  products ||--o{ order_items : identifies
  orders o|--o{ stock_movements : deducts
```

| Bảng | Dữ liệu và quy ước |
|---|---|
| roles, users | Vai trò, email duy nhất, hash bcrypt, trạng thái và chi nhánh của tài khoản |
| employees, stores | Hồ sơ, ca làm và cửa hàng. Hồ sơ nhân viên có thể liên kết một tài khoản |
| categories, products | Danh mục, SKU duy nhất, giá vốn, giá bán theo VND và ngưỡng cảnh báo |
| inventory | Một dòng tồn không âm cho mỗi cặp store_id, product_id |
| stock_movements | Số lượng có dấu, loại biến động, người ghi, đơn liên quan và thời gian |
| orders, order_items | Cửa hàng, người bán, tổng tiền, SKU, số lượng và giá tại lúc bán |
| audit_logs, sessions | Nhật ký thao tác và phiên có thời hạn, chỉ lưu hash của refresh token |
| schema_migrations, seed_runs | Phiên bản, checksum và bộ dữ liệu đã nạp |
