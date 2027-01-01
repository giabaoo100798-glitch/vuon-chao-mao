import { Page } from '../ui/kit.tsx'

const SRC: Array<[string, string, string]> = [
  ['Giọng đọc từ và âm tiết', 'Audio-CMN (2015) – Chen Wang, Yue Tan, Nicolas Vion, Hugo Pierre Lopez. Đã đổi tên tệp.', 'CC BY-SA 4.0'],
  ['Câu ví dụ và cách tách từ', 'hsk-sentences-audio. Bản dịch tiếng Việt do ứng dụng biên soạn, phát hành cùng giấy phép.', 'CC BY-SA 4.0'],
  ['Pinyin đối chiếu', 'CC-CEDICT (MDBG)', 'CC BY-SA 4.0'],
  ['Thứ tự nét và cấu tạo chữ', 'Make Me a Hanzi, từ phông Arphic PL', 'LGPL / Arphic PL'],
  ['Âm Hán Việt', 'hanviet-pinyin-wordlist', 'MIT'],
  ['Hoạt hình nét chữ', 'Hanzi Writer', 'MIT'],
  ['Nhận dạng tiếng Trung', 'Zipformer CTC (k2-fsa / sherpa-onnx)', 'Apache-2.0'],
  ['Giọng đọc câu đóng sẵn', 'Kokoro v1.1-zh', 'Apache-2.0'],
  ['Giọng đọc trong bộ giọng nói', 'Matcha-TTS zh-en của dengcunqin, bản chuyển đổi của csukuangfj. Tải từ Hugging Face khi bạn bấm tải.', 'trang mô hình không ghi giấy phép'],
  ['Lịch ôn tập', 'FSRS (ts-fsrs)', 'MIT'],
  ['Phông chữ giao diện', 'Be Vietnam Pro', 'OFL'],
]
export function About() {
  return (
    <Page title="Giới thiệu" back="/toi">
      <section className="card stack"><h2>Chinese Master AI</h2><p>Phiên bản 1.0.4. Bài học, ngữ pháp, hội thoại và nghĩa tiếng Việt được biên soạn riêng cho ứng dụng, theo danh sách 5.000 từ HSK 1–6 (phiên bản HSK 2.0).</p><p className="muted">Ứng dụng không liên kết với đơn vị tổ chức thi HSK. Nội dung chưa qua thẩm định của một hội đồng giáo viên; nếu thấy chỗ chưa đúng, hãy đối chiếu giáo trình chính thức.</p></section>
      <section className="card stack"><h2>Quyền riêng tư</h2><ul className="stack tight">
        <li>Ở chế độ khách, mọi dữ liệu học chỉ nằm trên máy bạn.</li>
        <li>Khi đăng nhập, tiến độ được đồng bộ về máy chủ bạn chọn trong mục Tôi → Máy chủ.</li>
        <li>Khi đã tải bộ giọng nói, giọng của bạn được xử lý ngay trên máy. Nếu bạn đăng nhập máy chủ, bản ghi được gửi về máy chủ đó để chấm rồi bỏ đi, không lưu lại.</li>
        <li>Khoá Claude API của bạn nằm trong kho khoá của điện thoại và chỉ được gửi tới Claude. Cuộc trò chuyện được lưu trên máy bạn.</li>
        <li>Khi dùng Gia sư AI, dịch hoặc chấm câu dịch, nội dung bạn viết cùng tóm tắt trình độ và lỗi hay gặp được gửi tới Claude của Anthropic để tạo câu trả lời; Anthropic giữ dữ liệu này theo chính sách của họ. Tên và email của bạn không được gửi kèm.</li>
        <li>Bạn có thể tải về hoặc xoá toàn bộ dữ liệu trong mục Tài khoản.</li></ul></section>
      <section className="card stack"><h2>Chấm phát âm hoạt động thế nào?</h2><p>Ứng dụng đo cao độ giọng nói để chấm thanh điệu, và dùng nhận dạng tiếng nói để kiểm tra phụ âm, vần. Với từ ngắn, kết quả thanh điệu khá tin cậy; với câu dài nói liền, máy chỉ báo lỗi khi khá chắc. Hãy xem điểm số như gợi ý luyện tập, không phải kết quả thi.</p></section>
      <section className="card stack"><h2>Nguồn dữ liệu</h2><ul className="stack">{SRC.map(([a, b, c]) => <li key={a}><b>{a}</b><p className="small muted">{b} · {c}</p></li>)}</ul></section>
    </Page>
  )
}
