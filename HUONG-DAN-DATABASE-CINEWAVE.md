# Hướng dẫn database CineWave

Tài liệu này áp dụng cho project `cinewave`. Các lệnh PowerShell cần chạy tại thư mục gốc của project:

```text
D:\Downloads\ĐỒ ÁN CHUYÊN NGÀNH\cinewave
```

## 1. Hệ thống đang lưu dữ liệu ở đâu?

### Cloudflare D1 (database chính)

D1 lưu tài khoản, hồ sơ, phiên đăng nhập, danh sách xem, tiến độ xem, gói VIP, hóa đơn, phân tích và dữ liệu quản trị.

- Binding: `DB`
- Cấu hình local: `wrangler.jsonc`
- Khai báo Sites: `.openai/hosting.json`
- Schema Drizzle: `db/schema.ts`
- Migrations: `drizzle/*.sql`
- File D1 local hiện tại:

```text
.wrangler\state\v3\d1\miniflare-D1DatabaseObject\faaf2b0445ab934c3aac48ddf0cdfade8f9bac050be98993748742cdd2cb05fb.sqlite
```

Không sao chép trực tiếp file `.sqlite` khi server đang chạy. Nên dùng `wrangler d1 export` để tạo snapshot SQL nhất quán.

### Cloudflare R2 (file upload)

R2 có binding `MEDIA`, dùng cho poster, video, phụ đề và media bài viết do admin upload. Bảng `media_assets` chỉ lưu metadata; nội dung file thật nằm trong R2 và không nằm trong file SQL.

Hiện R2 local không có object upload, và bảng `media_assets` có 0 bản ghi.

### Dữ liệu tĩnh trong source code

Những dữ liệu này không nằm trong D1, vì vậy phải gửi kèm source code:

- `data/licensed_catalog.json`: catalog phim nguồn mở.
- `public/media/sprite-fright-2021.mp4`: video local.
- `public/og.png`, `public/og-trending.png`: ảnh chia sẻ.
- `app/i18n/generated-translations.json`: bản dịch giao diện.

### Dữ liệu trong trình duyệt

- `localStorage`: trạng thái CineXu/phần thưởng theo từng trình duyệt.
- Cookie: chứa token phiên; D1 chỉ lưu hash của token.
- Service Worker Cache: cache offline, trình duyệt sẽ tự tạo lại.

Các phần này không được xuất vào SQL. Khi chuyển máy, người dùng phải đăng nhập lại.

### Supabase

Supabase không phải database chính. Project chỉ có health check tùy chọn qua `SUPABASE_URL` và `SUPABASE_PUBLISHABLE_KEY`. Khi hai biến này trống, Supabase ở trạng thái `disabled` và không có dữ liệu cần xuất.

## 2. Danh sách 20 bảng D1

| Bảng | Chức năng |
|---|---|
| `runtime_metadata` | Phiên bản/trạng thái schema runtime |
| `users` | Tài khoản, email, role, trạng thái, password hash |
| `profiles` | Hồ sơ xem, avatar, giao diện, giới hạn tuổi |
| `watchlist` | Danh sách phim đã lưu |
| `watch_progress` | Tiến độ xem phim |
| `subscriptions` | Gói VIP và thời hạn |
| `payment_invoices` | Hóa đơn thanh toán |
| `payment_events` | Sự kiện thanh toán/SePay |
| `playback_sessions` | Phiên phát phim |
| `title_reactions` | Cảm xúc/phản ứng với phim |
| `content_rights` | Quyền nội dung và thời hạn giấy phép |
| `analytics_events` | Sự kiện phân tích |
| `auth_sessions` | Phiên đăng nhập đã hash |
| `audit_events` | Nhật ký quản trị |
| `rate_limits` | Giới hạn tần suất login/API |
| `media_assets` | Metadata file lưu trong R2 |
| `managed_titles` | Phim/series do admin quản lý |
| `editorial_contents` | Blog/podcast/nội dung biên tập |
| `imported_movies` | Metadata/trailer nhập từ TMDB |
| `catalog_sync_runs` | Lịch sử đồng bộ catalog |

## 3. Kiểm tra database local

Xem danh sách bảng:

```powershell
npm run db:status
```

Chạy một câu SQL trực tiếp:

```powershell
npx wrangler d1 execute DB --local --persist-to ".wrangler/state" --command "SELECT COUNT(*) AS total FROM users"
```

Chạy file SQL tham khảo đi kèm:

```powershell
npx wrangler d1 execute DB --local --persist-to ".wrangler/state" --file ".\outputs\CineWave-SQL-tham-khao.sql" --yes
```

## 4. Xuất bản sao lưu SQL

Nên dừng `npm run dev` trước khi xuất.

```powershell
New-Item -ItemType Directory -Force outputs
npx wrangler d1 export DB --local --output ".\outputs\CineWave-D1-backup.sql" --skip-confirmation
```

Kiểm tra file và hash:

```powershell
Get-Item ".\outputs\CineWave-D1-backup.sql"
Get-FileHash ".\outputs\CineWave-D1-backup.sql" -Algorithm SHA256
```

Bản backup đã tạo ngày 08/11/2026:

```text
outputs\CineWave-D1-full-2026-11-08.sql
SHA-256: 3B27623C0450967455374764AFF3E1178E7A4B03E577C0D2C4E13DC76F8DF88A
```

File SQL chứa email, lịch sử xem, hóa đơn, password hash và session hash. Chỉ chia sẻ cho người tin cậy và nên đặt mật khẩu cho file nén.

## 5. Khôi phục trên máy mới

### Bước 1: cài source

```powershell
npm ci
Copy-Item .env.example .env.local
```

Trong `.env.local`, đặt tối thiểu:

```dotenv
CINEWAVE_LOCAL_AUTH=1
ADMIN_EMAILS=admin@example.com
CINEWAVE_RECOMMENDER_MODE=off
CINEWAVE_PAYMENT_MODE=demo
```

### Bước 2: import trước lần chạy đầu tiên

```powershell
npx wrangler d1 execute DB --local --persist-to ".wrangler/state" --file ".\outputs\CineWave-D1-full-2026-11-08.sql" --yes
npm run db:status
npm run dev
```

Mở `http://localhost:3000`. Tài khoản và password hash được giữ nguyên, nhưng phiên/cookie cũ không được chuyển nên cần đăng nhập lại.

Nếu máy mới đã chạy app và tạo database trống, hãy dừng server, đổi tên `.wrangler\state` thành một thư mục backup, sau đó import lại. Không xóa state cũ trước khi có bản sao.

## 6. Tạo và áp dụng migration

Sau khi chỉnh `db/schema.ts`:

```powershell
npm run db:generate
```

Kiểm tra file SQL mới trong `drizzle/`. Không sửa hoặc xóa migration đã áp dụng.

Áp dụng migration local khi cần:

```powershell
npx wrangler d1 migrations apply DB --local --persist-to ".wrangler/state"
```

Trước migration quan trọng, luôn xuất backup SQL.

## 7. Các truy vấn SQL thường dùng

### Liệt kê bảng

```sql
SELECT name
FROM sqlite_master
WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
ORDER BY name;
```

### Danh sách tài khoản an toàn

Không truy vấn `password_hash`, `password_salt` hoặc `token_hash` nếu không thật sự cần.

```sql
SELECT id, email, display_name, role, status, created_at
FROM users
ORDER BY created_at DESC;
```

### Gói VIP hiện hành

```sql
SELECT u.email, s.plan_code, s.status, s.current_period_end, s.provider
FROM subscriptions AS s
JOIN users AS u ON u.id = s.user_id
ORDER BY s.updated_at DESC;
```

### Hóa đơn

```sql
SELECT transfer_content, plan_code, amount_vnd, status, provider,
       created_at, expires_at, paid_at
FROM payment_invoices
ORDER BY created_at DESC
LIMIT 100;
```

### Tiến độ xem

```sql
SELECT u.email, p.name AS profile_name, w.movie_id,
       w.position_seconds, w.updated_at
FROM watch_progress AS w
JOIN users AS u ON u.id = w.user_id
JOIN profiles AS p ON p.id = w.profile_id
ORDER BY w.updated_at DESC
LIMIT 100;
```

### Thống kê analytics

```sql
SELECT event_name, COUNT(*) AS total, MAX(created_at) AS latest_event
FROM analytics_events
GROUP BY event_name
ORDER BY total DESC;
```

### Kiểm tra phiên đăng nhập còn hạn

```sql
SELECT u.email, COUNT(*) AS active_sessions, MAX(s.last_seen_at) AS last_seen
FROM auth_sessions AS s
JOIN users AS u ON u.id = s.user_id
WHERE s.expires_at > datetime('now')
GROUP BY u.email
ORDER BY active_sessions DESC;
```

## 8. Các lệnh thay đổi dữ liệu (chỉ dùng sau khi backup)

Mỗi lệnh bên dưới có thể thay đổi dữ liệu thật. Thay email mẫu bằng email chính xác và chạy từng lệnh riêng.

Cấp quyền admin:

```sql
UPDATE users
SET role = 'admin', updated_at = datetime('now')
WHERE email = 'admin@example.com' AND status = 'active';
```

Mở khóa tài khoản:

```sql
UPDATE users
SET status = 'active', updated_at = datetime('now')
WHERE email = 'user@example.com';
```

Xóa phiên đăng nhập đã hết hạn:

```sql
DELETE FROM auth_sessions
WHERE expires_at <= datetime('now');
```

Xóa rate-limit đã hết hạn:

```sql
DELETE FROM rate_limits
WHERE expires_at <= datetime('now');
```

Không sửa trực tiếp `password_hash`, `password_salt`, `token_hash`, `provider_transaction_id` hoặc `payload_json`. Không tự chuyển hóa đơn thành `paid`; hãy dùng luồng thanh toán của ứng dụng.

## 9. Production và remote D1

`wrangler.jsonc` hiện có `database_id` placeholder:

```text
00000000-0000-4000-8000-000000000000
```

Vì vậy không chạy lệnh `--remote` cho đến khi D1 production thật đã được liên kết và xác minh. Lệnh remote chỉ dùng sau khi có đúng database ID và đăng nhập đúng tài khoản Cloudflare:

```powershell
# Chỉ là mẫu, không chạy với database_id placeholder.
npx wrangler d1 export DB --remote --output ".\outputs\CineWave-production-backup.sql"
```

Database local và database production là hai kho dữ liệu tách biệt. Import local không tự động thay đổi production.

## 10. Chia sẻ project sang máy khác

Gửi:

- Toàn bộ source `cinewave`.
- File `outputs/CineWave-D1-full-2026-11-08.sql`.
- Toàn bộ thư mục `data/` và `public/`.

Có thể bỏ khỏi file nén:

- `node_modules/`
- `dist/`
- `.vinext/`
- `.wrangler/`
- log và test output

Không gửi `.env.local`, secret Turnstile, khóa SePay hoặc token TMDB. Máy nhận tự tạo `.env.local` và cấu hình khóa của họ.

## 11. Nguyên tắc an toàn

1. Backup trước mọi `UPDATE`, `DELETE`, migration hoặc import.
2. Dừng server trước khi sao chép file SQLite local.
3. Không commit `.env.local`, `.wrangler/` hoặc file backup có dữ liệu cá nhân.
4. Không xóa/chỉnh migration cũ; tạo migration mới.
5. Không dùng file SQL từ nguồn không tin cậy.
6. Kiểm tra hash file khi chuyển qua mạng.
7. Bản SQL có dữ liệu cá nhân phải được nén có mật khẩu.

