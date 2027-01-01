# Chinese Master AI

Ứng dụng học tiếng Trung cho người Việt, từ mất gốc đến HSK 6, có chương trình riêng về tiếng Trung công xưởng, chấm phát âm và trò chuyện bằng giọng nói với AI. Chạy trên Android, iOS và trình duyệt.

## Có gì trong ứng dụng

| Phần | Nội dung |
|---|---|
| Lộ trình | 82 bài: Mất gốc, HSK 1–6, Tiếng Trung công xưởng. Mỗi bài có mục tiêu, từ vựng, ngữ pháp, hội thoại, bài kiểm tra |
| Từ vựng | 5.467 từ: chữ giản thể, pinyin, nghĩa Việt, âm thanh, câu ví dụ, cách nhớ (Hán Việt, bộ thủ, ghép nghĩa). 4.525 từ có bản ghi giọng người thật |
| Luyện viết | 2.679 chữ: hoạt hình thứ tự nét, viết theo mẫu, tự viết rồi chấm điểm, 214 bộ thủ |
| Nghe và nói | Chấm thanh điệu, âm đầu, vần; giải thích lỗi bằng tiếng Việt |
| Phòng nói chuyện | Nói trực tiếp với 4 nhân vật AI: chữ hiện dần khi nói, đáp bằng giọng nói, gợi ý câu, sửa câu, chế độ rảnh tay |
| Gia sư AI | Hỏi đáp, ngữ pháp, sửa câu, hội thoại theo trình độ, dịch hai chiều; nhớ trình độ và lỗi hay gặp |
| Kiểm tra | Trắc nghiệm, nghe, điền từ, sắp xếp câu, dịch, nói; chấm điểm kèm giải thích |
| Quản lý | Ôn tập ngắt quãng (FSRS), lịch sử, thống kê, nhắc học mỗi ngày, đồng bộ nhiều máy |

Học, viết chữ, ôn tập và chấm thanh điệu dùng được **không cần mạng, không cần tài khoản**. Gia sư AI, Phòng nói chuyện và dịch có hai cách dùng:

- **Dùng một mình, không máy chủ**: trong app mở **Tôi → AI của bạn**, dán khoá Claude API của mình và tải bộ giọng nói (160–320 MB, một lần). Khoá nằm trong kho khoá của điện thoại và chỉ được gửi tới Claude; nhận dạng và đọc thành tiếng chạy ngay trên máy (sherpa-onnx WASM).
- **Nhiều người dùng hoặc đồng bộ nhiều máy**: chạy máy chủ của bạn theo hướng dẫn bên dưới.

## Chạy thử trên máy tính

Cần Node.js 22.18 trở lên (lệnh `cap` cần Node 24).

```bash
npm install
npm run models          # tải mô hình giọng nói, khoảng 550 MB, chỉ một lần
npm run models -- --phone   # bộ giọng nói của điện thoại, chỉ cần để chạy kiểm thử
cp .env.example .env    # điền ANTHROPIC_API_KEY để bật phần AI
npm run build           # dựng nội dung và giao diện
npm start               # mở http://localhost:8787
```

Khi sửa mã, chạy song song `npm run dev:server` và `npm run dev:app`, rồi mở http://localhost:5173.

Thiếu `ANTHROPIC_API_KEY` thì phần AI báo rõ là chưa bật. Thiếu mô hình giọng nói thì ứng dụng dùng giọng đọc của thiết bị và chỉ chấm thanh điệu.

## Đưa lên máy chủ

Cần một máy chủ Linux có Docker (gợi ý: 4 nhân CPU, 4 GB RAM, 10 GB đĩa) và một tên miền trỏ về máy chủ đó.

```bash
cp .env.example .env    # điền DOMAIN, ANTHROPIC_API_KEY, SMTP_URL
docker compose up -d --build
```

Caddy tự xin chứng chỉ HTTPS. Lần đầu khởi động mất vài phút để tải mô hình giọng nói. Mở `https://<tên miền>/api/health` để kiểm tra.

- **Cơ sở dữ liệu**: SQLite, nằm trong volume `data`. Sao lưu: `docker compose exec app node -e "new (require('node:sqlite').DatabaseSync)('/data/cma.sqlite').exec(\"VACUUM INTO '/data/backup.sqlite'\")"` rồi chép tệp `backup.sqlite` ra ngoài.
- **Quên mật khẩu** chỉ hoạt động khi có `SMTP_URL`.
- **Chi phí AI**: tính theo lượng dùng trên tài khoản Claude API của bạn. `AI_DAILY_LIMIT` giới hạn số lượt mỗi người mỗi ngày; nên đặt thêm hạn mức chi tiêu trong Claude Console.
- Mô hình mặc định yêu cầu tổ chức của bạn cho phép Anthropic lưu dữ liệu 30 ngày; đổi bằng biến `AI_MODEL`. Khi mô hình từ chối một yêu cầu, máy chủ cho phép Claude API tự chuyển sang mô hình dự phòng.

## Dựng ứng dụng điện thoại

Địa chỉ máy chủ được nhúng lúc dựng. Người dùng vẫn đổi được trong **Tôi → Máy chủ**; chỉ chấp nhận `https://`.

```bash
VITE_API_URL=https://hoc.example.com npm run build
cd app && npx cap sync
```

### Android

Cần Android Studio (hoặc JDK 21 và Android SDK 37).

```bash
cd app/android
./gradlew assembleDebug     # app/build/outputs/apk/debug/app-debug.apk
```

Bản phát hành: tạo khoá ký một lần, **giữ kỹ tệp và mật khẩu** (mất khoá là không cập nhật được ứng dụng).

```bash
keytool -genkeypair -v -keystore release.jks -alias cma -keyalg RSA -keysize 4096 -validity 10000
cat > keystore.properties <<EOF
storeFile=release.jks
storePassword=...
keyAlias=cma
keyPassword=...
EOF
./gradlew bundleRelease     # app/build/outputs/bundle/release/app-release.aab, tải lên Google Play
```

### iOS

Bắt buộc có máy Mac với Xcode và tài khoản Apple Developer.

```bash
cd app && npx cap open ios
```

Trong Xcode: chọn target **App → Signing & Capabilities**, chọn Team, rồi **Product → Archive** để gửi lên App Store Connect.

### Trước khi phát hành

1. Đổi `appId` trong `app/capacitor.config.ts`, `app/android/app/build.gradle` và Xcode thành mã của bạn (không đổi được sau khi đã lên chợ).
2. Tăng `versionCode`/`versionName` (Android) và Version/Build (iOS) ở mỗi lần cập nhật.
3. Đăng [PRIVACY.md](PRIVACY.md) lên một địa chỉ công khai sau khi điền tên và cách liên hệ; cả hai chợ đều yêu cầu.
4. Khai báo thu thập: email, tên, tiến độ học, bản ghi âm (xử lý rồi bỏ), nội dung gửi cho AI.
5. Nhờ giáo viên tiếng Trung rà lại nội dung. Bài học và bản dịch do AI soạn, đã qua kiểm tra tự động về pinyin, cấu trúc, đáp án, nhưng chưa có giáo viên thẩm định.
6. Cài bản dựng lên điện thoại thật, thử micro, giọng đọc và thông báo nhắc học.

## Cấu trúc mã

```
content/          Bài học, nghĩa từ, câu ví dụ dạng văn bản (nguồn gốc của mọi nội dung)
scripts/          Dựng và kiểm tra nội dung, tải mô hình
packages/ai/      Gia sư AI và phòng nói chuyện, dùng chung cho máy chủ và ứng dụng
packages/core/    Lõi dùng chung: pinyin, chấm thanh điệu, chấm chữ viết, FSRS, tạo đề
server/           API: tài khoản, đồng bộ, giọng nói, gia sư AI (Fastify, SQLite)
app/              Giao diện React; android/ và ios/ là dự án Capacitor
tests/            Kiểm thử lõi, máy chủ, nội dung và trên trình duyệt
```

**Thêm bài học**: sửa tệp trong `content/lessons/`, chạy `npm run content`. Lệnh này dừng lại nếu pinyin lệch số chữ, thiếu bản dịch, thiếu ví dụ hoặc đáp án sai. **Thêm nhân vật**: `packages/core/src/personas.ts` và `packages/ai/src/room.ts`.

## Kiểm thử

```bash
npm run typecheck
npm test        # phần trình duyệt cần npm run build trước và Chromium của Playwright
```

## Bảo mật

Mật khẩu băm bằng scrypt; mã phiên chỉ lưu dạng băm trên máy chủ, nằm trong Keychain/Keystore trên điện thoại; khoá Claude của máy chủ chỉ ở máy chủ, khoá riêng của người dùng chỉ ở điện thoại của họ; có giới hạn tần suất, CSP và kiểm tra dữ liệu vào. Âm thanh xử lý trên máy chủ của bạn rồi bỏ, không lưu. Tên và email không gửi cho AI.

## Giấy phép dữ liệu

Xem [NOTICE.md](NOTICE.md). Một số nguồn dùng CC BY-SA 4.0: được dùng thương mại nhưng phải ghi nguồn và chia sẻ bản chỉnh sửa của phần dữ liệu đó cùng giấy phép.
