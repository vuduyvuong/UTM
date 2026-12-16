import * as React from 'react'
import { Trash2, X } from 'lucide-react'
import { api, avatarInitials, safeAvatarUrl } from '@/lib/api'
import type { UserAccount } from '@/types/utm'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { toast } from '@/components/ui/toast'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { PromptDialog } from '@/components/common/PromptDialog'

interface ProfilePageProps {
  me: UserAccount
  onUpdated: (next: UserAccount) => void
}

export function ProfilePage({ me, onUpdated }: ProfilePageProps) {
  const isOperator = me.role === 'OPERATOR'
  const isBusiness = me.accountType === 'BUSINESS'

  const [form, setForm] = React.useState({
    fullName: me.fullName || '',
    email: me.email || '',
    phone: me.phone || '',
    address: me.address || '',
    avatarUrl: me.avatarUrl || '',
    companyName: me.companyName || '',
    representative: me.representative || '',
    licenseNumber: me.licenseNumber || '',
    currentPassword: '',
    newPassword: '',
  })
  const [saving, setSaving] = React.useState(false)
  const [reqDeleteOpen, setReqDeleteOpen] = React.useState(false)
  const [cancelDeleteOpen, setCancelDeleteOpen] = React.useState(false)

  React.useEffect(() => {
    setForm((prev) => ({
      ...prev,
      fullName: me.fullName || '',
      email: me.email || '',
      phone: me.phone || '',
      address: me.address || '',
      avatarUrl: me.avatarUrl || '',
      companyName: me.companyName || '',
      representative: me.representative || '',
      licenseNumber: me.licenseNumber || '',
    }))
  }, [me])

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (form.newPassword && !form.currentPassword) {
      toast.add({
        title: 'Vui lòng nhập mật khẩu hiện tại để đổi mật khẩu.',
        type: 'error',
      })
      return
    }
    setSaving(true)
    try {
      const payload: Record<string, string> = {
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        address: form.address.trim(),
        avatarUrl: form.avatarUrl.trim(),
      }
      if (isBusiness) {
        payload.companyName = form.companyName.trim()
        payload.representative = form.representative.trim()
        payload.licenseNumber = form.licenseNumber.trim()
      }
      if (form.newPassword) {
        payload.currentPassword = form.currentPassword
        payload.newPassword = form.newPassword
      }
      const next = await api<UserAccount>('/auth/me', 'PUT', payload)
      onUpdated(next)
      setForm((prev) => ({ ...prev, currentPassword: '', newPassword: '' }))
      toast.add({ title: 'Đã cập nhật hồ sơ cá nhân.', type: 'success' })
    } catch (err) {
      toast.add({
        title: 'Cập nhật hồ sơ thất bại',
        description: err instanceof Error ? err.message : undefined,
        type: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  const displayName = me.displayName || me.fullName || me.username
  const previewAvatar = safeAvatarUrl(form.avatarUrl)

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Thông tin hồ sơ cá nhân</CardTitle>
          <CardDescription>
            Chủ tài khoản tự cập nhật thông tin cá nhân và mật khẩu của mình.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <div className="flex items-center gap-4 rounded-xl border bg-muted/30 p-4">
            <Avatar className="size-14">
              {previewAvatar && <AvatarImage src={previewAvatar} alt={displayName} />}
              <AvatarFallback className="text-base font-medium">
                {avatarInitials(displayName)}
              </AvatarFallback>
            </Avatar>
            <div className="flex flex-col gap-0.5">
              <span className="text-base font-semibold">{displayName}</span>
              <span className="text-xs text-muted-foreground">
                @{me.username} · {me.role} · {isBusiness ? 'Doanh nghiệp' : 'Cá nhân'}
              </span>
            </div>
          </div>

          <form onSubmit={handleSave} className="flex flex-col gap-5">
            <FieldGroup>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Tên đăng nhập</FieldLabel>
                  <Input value={me.username} disabled />
                </Field>
                <Field>
                  <FieldLabel>Vai trò / Loại tài khoản</FieldLabel>
                  <Input
                    value={`${me.role} · ${isBusiness ? 'Doanh nghiệp' : 'Cá nhân'}`}
                    disabled
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="pf-fullname">Họ và tên</FieldLabel>
                  <Input
                    id="pf-fullname"
                    maxLength={100}
                    required
                    value={form.fullName}
                    onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="pf-email">Email</FieldLabel>
                  <Input
                    id="pf-email"
                    type="email"
                    maxLength={100}
                    required
                    value={form.email}
                    onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="pf-phone">Điện thoại</FieldLabel>
                  <Input
                    id="pf-phone"
                    pattern="[0-9+ .-]{8,20}"
                    required
                    value={form.phone}
                    onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="pf-addr">Địa chỉ</FieldLabel>
                  <Input
                    id="pf-addr"
                    maxLength={255}
                    value={form.address}
                    onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel htmlFor="pf-avatar">URL ảnh đại diện</FieldLabel>
                <Input
                  id="pf-avatar"
                  maxLength={255}
                  placeholder="https://..."
                  value={form.avatarUrl}
                  onChange={(e) => setForm((p) => ({ ...p, avatarUrl: e.target.value }))}
                />
              </Field>

              {isBusiness && (
                <>
                  <Separator />
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="pf-comp">Tên doanh nghiệp</FieldLabel>
                      <Input
                        id="pf-comp"
                        maxLength={255}
                        value={form.companyName}
                        onChange={(e) => setForm((p) => ({ ...p, companyName: e.target.value }))}
                      />
                    </Field>
                    <Field>
                      <FieldLabel>Mã số thuế</FieldLabel>
                      <Input value={me.taxCode || ''} disabled />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="pf-rep">Người đại diện</FieldLabel>
                      <Input
                        id="pf-rep"
                        maxLength={100}
                        value={form.representative}
                        onChange={(e) => setForm((p) => ({ ...p, representative: e.target.value }))}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="pf-lic">Số giấy phép kinh doanh</FieldLabel>
                      <Input
                        id="pf-lic"
                        maxLength={100}
                        value={form.licenseNumber}
                        onChange={(e) => setForm((p) => ({ ...p, licenseNumber: e.target.value }))}
                      />
                    </Field>
                  </div>
                </>
              )}

              <Separator />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="pf-cur-pass">Mật khẩu hiện tại (nếu đổi mật khẩu)</FieldLabel>
                  <Input
                    id="pf-cur-pass"
                    type="password"
                    autoComplete="current-password"
                    value={form.currentPassword}
                    onChange={(e) => setForm((p) => ({ ...p, currentPassword: e.target.value }))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="pf-new-pass">Mật khẩu mới (tối thiểu 8 ký tự)</FieldLabel>
                  <Input
                    id="pf-new-pass"
                    type="password"
                    minLength={8}
                    maxLength={72}
                    autoComplete="new-password"
                    value={form.newPassword}
                    onChange={(e) => setForm((p) => ({ ...p, newPassword: e.target.value }))}
                  />
                </Field>
              </div>
            </FieldGroup>

            <div className="flex justify-end">
              <Button type="submit" disabled={saving}>
                {saving ? 'Đang lưu...' : 'Cập nhật hồ sơ'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {isOperator && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Yêu cầu xóa tài khoản</CardTitle>
            <CardDescription>
              {me.deleteRequested
                ? `Đã gửi yêu cầu xóa tài khoản${me.deleteRequestReason ? ` (Lý do: ${me.deleteRequestReason})` : ''}. Đang chờ Admin xử lý.`
                : 'Nếu doanh nghiệp giải thể hoặc cá nhân ngừng sử dụng, bạn có thể gửi yêu cầu xóa tài khoản để Admin xử lý (yêu cầu không còn kế hoạch bay đang mở).'}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex justify-end gap-2">
            {me.deleteRequested ? (
              <Button variant="outline" onClick={() => setCancelDeleteOpen(true)}>
                <X data-icon="inline-start" />
                Hủy yêu cầu xóa
              </Button>
            ) : (
              <Button variant="destructive" onClick={() => setReqDeleteOpen(true)}>
                <Trash2 data-icon="inline-start" />
                Gửi yêu cầu xóa tài khoản
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      <PromptDialog
        open={reqDeleteOpen}
        onOpenChange={setReqDeleteOpen}
        title="Yêu cầu xóa tài khoản"
        fieldLabel="Lý do (tùy chọn)"
        destructive
        onSubmit={async (reason) => {
          const next = await api<UserAccount>('/auth/me/request-delete', 'POST', { reason })
          onUpdated(next)
          toast.add({ title: 'Đã gửi yêu cầu xóa tài khoản tới Admin.', type: 'success' })
        }}
      />

      <ConfirmDialog
        open={cancelDeleteOpen}
        onOpenChange={setCancelDeleteOpen}
        title="Hủy yêu cầu xóa tài khoản"
        description="Xác nhận hủy yêu cầu xóa tài khoản?"
        onConfirm={async () => {
          const next = await api<UserAccount>('/auth/me/request-delete', 'DELETE')
          onUpdated(next)
          toast.add({ title: 'Đã hủy yêu cầu xóa tài khoản.', type: 'success' })
        }}
      />
    </div>
  )
}
