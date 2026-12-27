import type { PageResponse } from '@/types/utm'

let unauthorizedHandler: (() => void) | null = null

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler
}

export async function api<T>(
  path: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET',
  body?: unknown,
): Promise<T> {
  const response = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = response.status === 204 ? '' : await response.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = { message: text }
    }
  }
  if (!response.ok) {
    if (response.status === 401 && unauthorizedHandler) {
      unauthorizedHandler()
    }
    const msg =
      (data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
        ? data.message
        : null) || `Yêu cầu không thành công (${response.status})`
    throw new Error(msg)
  }
  return data as T
}

export async function allPages<T>(path: string): Promise<T[]> {
  const rows: T[] = []
  let page = 0
  let result: PageResponse<T>
  do {
    const sep = path.includes('?') ? '&' : '?'
    result = await api<PageResponse<T>>(`${path}${sep}size=100&page=${page++}`)
    rows.push(...result.content)
  } while (page < result.totalPages)
  return rows
}

export async function downloadFile(url: string, filename: string, errorMessage: string) {
  const res = await fetch(url, { credentials: 'same-origin' })
  if (!res.ok) throw new Error(errorMessage)
  const blob = await res.blob()
  triggerBlobDownload(blob, filename)
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function formatTime(time?: string | null): string {
  if (!time) return '—'
  const d = new Date(time)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
}

export function formatLocalDateTime(date: Date): string {
  const utc7 = new Date(date.getTime() + 7 * 60 * 60 * 1000)
  return utc7.toISOString().slice(0, 16)
}

export function parseLocalUtcIso(timeStr?: string | null): string | null {
  const raw = String(timeStr || '').trim()
  if (!raw) return null
  const normalized =
    raw.length === 16 ? `${raw}:00+07:00` : raw.includes('+') || raw.endsWith('Z') ? raw : `${raw}+07:00`
  const d = new Date(normalized)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export function prettyJson(json?: string | null): string {
  if (!json) return ''
  try {
    return JSON.stringify(JSON.parse(json), null, 2)
  } catch {
    return json
  }
}

export function avatarInitials(name?: string | null): string {
  const parts = String(name || '?')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (!parts.length) return '?'
  return parts.length === 1
    ? parts[0].slice(0, 2).toUpperCase()
    : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export function safeAvatarUrl(url?: string | null): string {
  const raw = String(url || '').trim()
  if (!raw) return ''
  if (raw.startsWith('/') || /^https?:\/\//i.test(raw)) return raw
  return ''
}

export const DRONE_TYPE_LABELS: Record<string, string> = {
  MULTIROTOR: 'Multirotor · Đa cánh quạt',
  FIXED_WING: 'Fixed-wing · Cánh bằng',
  HYBRID: 'Hybrid VTOL · Lai VTOL',
}

export const FLIGHT_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Từ chối',
  ACTIVE: 'Đang bay',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã hủy',
}

export const DRONE_REG_LABELS: Record<string, string> = {
  PENDING: 'Chờ duyệt UVIN',
  APPROVED: 'Đã cấp UVIN',
  REJECTED: 'Từ chối',
  REVOKED: 'Đã thu hồi',
}

export const CREW_VERIFY_LABELS: Record<string, string> = {
  PENDING: 'Chờ xác thực',
  VERIFIED: 'Đã xác thực',
  REJECTED: 'Từ chối',
  REVOKED: 'Đã thu hồi',
}

export const DELIVERY_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Đang chờ',
  MOCK_DELIVERED: 'Mock đã nhận',
  DELIVERED: 'Đã chuyển thành công',
  SUPERSEDED: 'Đã có bản tin mới hơn',
  FAILED: 'Lỗi chuyển dữ liệu',
}

export const TARGET_LABELS: Record<string, string> = {
  SIMULATION: 'Mô phỏng',
  MONITORING: 'Giám sát',
}

export const ACTIVE_FILTER_LABELS: Record<string, string> = {
  true: 'Đang hiệu lực',
  false: 'Đã xóa mềm',
}

export const SORT_FILTER_LABELS: Record<string, string> = {
  'created_at,desc': 'Mới tạo trước',
  'created_at,asc': 'Cũ tạo trước',
}
