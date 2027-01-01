import Anthropic from '@anthropic-ai/sdk'

/** Lỗi có thông báo tiếng Việt an toàn để hiển thị cho người dùng. */
export class HttpError extends Error {
  readonly statusCode: number
  constructor(statusCode: number, message: string) {
    super(message)
    this.statusCode = statusCode
  }
}

/** @param own Người học dùng khoá của chính mình trong ứng dụng, nên được chỉ cách tự xử lý. */
export function explainAiError(e: unknown, own = false): HttpError {
  if (e instanceof HttpError) return e
  if (own && e instanceof Anthropic.APIError) {
    const m = e.message
    if (/credit balance|billing/i.test(m)) return new HttpError(402, 'Tài khoản Claude API của bạn đã hết tiền. Hãy nạp thêm ở platform.claude.com → Billing rồi thử lại.')
    if (/CORS/i.test(m)) return new HttpError(403, 'Tổ chức của khoá này không cho gọi thẳng từ ứng dụng. Hãy dùng khoá của một tài khoản cá nhân.')
    if (/retention/i.test(m)) return new HttpError(403, 'Tài khoản của khoá này không cho lưu dữ liệu 30 ngày nên chưa dùng được mô hình đang chọn.')
    if (e instanceof Anthropic.APIConnectionError) return new HttpError(0, 'Không kết nối được tới Claude. Hãy kiểm tra mạng rồi thử lại.')
    if (e instanceof Anthropic.PermissionDeniedError) return new HttpError(403, 'Khoá này không được phép dùng mô hình đang chọn. Hãy tạo khoá mới ở platform.claude.com rồi nhập lại.')
    if (e instanceof Anthropic.AuthenticationError) return new HttpError(401, 'Khoá Claude API không đúng hoặc đã bị thu hồi. Vào Tôi → AI của bạn để nhập lại.')
    if (e instanceof Anthropic.RateLimitError) return new HttpError(429, 'Bạn gửi hơi nhanh, hoặc đã chạm hạn mức chi tiêu của tài khoản Claude API. Đợi một phút rồi thử lại.')
  }
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new HttpError(503, 'Khoá API của Gia sư AI trên máy chủ không hợp lệ. Hãy báo người quản trị.')
  if (e instanceof Anthropic.RateLimitError) return new HttpError(429, 'Gia sư AI đang quá tải. Vui lòng thử lại sau ít phút.')
  if (e instanceof Anthropic.BadRequestError) return new HttpError(502, 'Gia sư AI từ chối yêu cầu này. Hãy bắt đầu cuộc trò chuyện mới và thử lại.')
  return new HttpError(502, 'Không kết nối được với Gia sư AI. Vui lòng thử lại.')
}
