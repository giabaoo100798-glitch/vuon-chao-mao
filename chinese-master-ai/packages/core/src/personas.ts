/** Nhân vật trong Phòng nói chuyện. Lời chỉ dẫn cho mô hình nằm ở máy chủ. */
export type Voice = 'nu' | 'nam' | 'nu2' | 'nam2'
export const PERSONAS = {
  'dong-da': { name: 'Cô Chu đanh đá', zh: '周老师', voice: 'nu2', desc: 'Trêu thẳng tay khi bạn nói sai, nhưng chỉ vì muốn bạn tiến bộ nhanh' },
  'diu-dang': { name: 'Cô Lâm dịu dàng', zh: '林老师', voice: 'nu', desc: 'Nói chậm, câu ngắn, luôn động viên. Hợp người mới bắt đầu' },
  'ban-than': { name: 'Tiểu Vũ, bạn thân', zh: '小宇', voice: 'nam', desc: 'Tám chuyện đời thường: ăn uống, phim ảnh, du lịch, công việc' },
  'quan-ly': { name: 'Quản lý Vương', zh: '王经理', voice: 'nam2', desc: 'Sếp người Trung ở xưởng: hỏi tiến độ, lỗi hàng, máy CNC, khuôn' },
} as const satisfies Record<string, { name: string; zh: string; voice: Voice; desc: string }>
export type Persona = keyof typeof PERSONAS

/** Câu có pinyin, cắt theo từ. */
export interface Spoken { w: string[]; p: string[]; vi: string }
export interface Fix { s: Spoken; why: string }
/** Một lượt lời đã lưu trong Phòng nói chuyện. */
export type RoomTurn = { role: 'user'; s: Spoken; fix?: Fix } | { role: 'assistant'; s: Spoken; hints: Spoken[] }
