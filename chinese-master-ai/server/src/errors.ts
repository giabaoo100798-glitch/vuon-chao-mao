/** Lỗi có thông báo tiếng Việt an toàn để hiển thị cho người dùng. */
export class HttpError extends Error {
  readonly statusCode: number
  constructor(statusCode: number, message: string) {
    super(message)
    this.statusCode = statusCode
  }
}
