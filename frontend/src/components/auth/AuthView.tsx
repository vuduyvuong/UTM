import * as React from 'react'
import { Building2, CheckCircle2, Moon, Navigation, Sun, User } from 'lucide-react'
import { api } from '@/lib/api'
import { useTheme } from '@/lib/theme'
import type { AccountType, UserAccount } from '@/types/utm'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/toast'
import { IconAction } from '@/components/common/IconAction'

interface AuthViewProps {
  onSuccess: (user: UserAccount) => void | Promise<void>
}

export function AuthView({ onSuccess }: AuthViewProps) {
  const { theme, toggleTheme } = useTheme()
  const [authTab, setAuthTab] = React.useState<'login' | 'register'>('login')
  const [submitting, setSubmitting] = React.useState(false)

  // Login state
  const [loginUsername, setLoginUsername] = React.useState('')
  const [loginPassword, setLoginPassword] = React.useState('')

  // Register state
  const [accountType, setAccountType] = React.useState<AccountType>('INDIVIDUAL')
  const [regForm, setRegForm] = React.useState({
    username: '',
    fullName: '',
    nationalId: '',
    companyName: '',
    taxCode: '',
    representative: '',
    licenseNumber: '',
    address: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
  })

  function updateReg(field: keyof typeof regForm, value: string) {
    setRegForm((prev) => ({ ...prev, [field]: value }))
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    try {
      const me = await api<UserAccount>('/auth/login', 'POST', {
        username: loginUsername.trim(),
        password: loginPassword,
      })
      setLoginPassword('')
      await onSuccess(me)
    } catch (err) {
      toast.add({
        title: 'Đăng nhập thất bại',
        description: err instanceof Error ? err.message : 'Vui lòng kiểm tra lại thông tin.',
        type: 'error',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault()
    if (regForm.password !== regForm.confirmPassword) {
      toast.add({
        title: 'Mật khẩu xác nhận không khớp',
        type: 'error',
      })
      return
    }
    setSubmitting(true)
    try {
      const payload: Record<string, unknown> = {
        accountType,
        username: regForm.username.trim(),
        address: regForm.address.trim(),
        email: regForm.email.trim(),
        phone: regForm.phone.trim(),
        password: regForm.password,
      }
      if (accountType === 'INDIVIDUAL') {
        payload.fullName = regForm.fullName.trim()
        payload.nationalId = regForm.nationalId.trim()
      } else {
        payload.companyName = regForm.companyName.trim()
        payload.taxCode = regForm.taxCode.trim()
        payload.representative = regForm.representative.trim()
        payload.licenseNumber = regForm.licenseNumber.trim()
      }
      const me = await api<UserAccount>('/auth/register', 'POST', payload)
      await onSuccess(me)
    } catch (err) {
      toast.add({
        title: 'Đăng ký thất bại',
        description: err instanceof Error ? err.message : 'Vui lòng kiểm tra lại thông tin.',
        type: 'error',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid min-h-svh lg:grid-cols-[1.05fr_1fr]">
      {/* Left Showcase */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-slate-950 p-10 text-slate-50 lg:flex">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(59,130,246,0.16),transparent_48%),radial-gradient(circle_at_85%_80%,rgba(99,102,241,0.12),transparent_45%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20 [background-image:linear-gradient(to_right,rgba(148,163,184,0.15)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.15)_1px,transparent_1px)] [background-size:48px_48px]"
        />

        <div className="relative z-10 flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-primary/20 text-primary-foreground ring-1 ring-white/15">
            <Navigation className="size-5" />
          </div>
          <div className="flex flex-col">
            <span className="text-base font-semibold tracking-tight">SkyPermit</span>
            <span className="text-[11px] tracking-[0.18em] text-slate-400 uppercase">
              UTM Registration
            </span>
          </div>
        </div>

        <div className="relative z-10 flex max-w-md flex-col gap-6">
          <span className="w-fit rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium tracking-wide text-slate-300">
            Nền tảng quản lý bay UAV
          </span>
          <h1 className="text-4xl font-semibold tracking-tight text-white leading-[1.15]">
            Mọi hành trình an toàn bắt đầu từ đây.
          </h1>
          <p className="text-sm leading-relaxed text-slate-300">
            Khai báo phương tiện, lập kế hoạch bay 4D và theo dõi điều phối không phận trên một
            nền tảng thống nhất.
          </p>
          <div className="flex flex-col gap-3 pt-2 text-sm text-slate-200">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="size-4 text-sky-400" />
              <span>Đăng ký hồ sơ phương tiện &amp; nhân sự trực tuyến</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="size-4 text-sky-400" />
              <span>Lập quỹ đạo bay 4D &amp; đối chiếu vùng cấm bay</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="size-4 text-sky-400" />
              <span>Theo dõi trạng thái phê duyệt &amp; giám sát thời gian thực</span>
            </div>
          </div>
        </div>

        <p className="relative z-10 text-xs text-slate-500">
          © 2026 SkyPermit · Hệ thống đăng ký hoạt động bay UAV
        </p>
      </aside>

      {/* Right Form Panel */}
      <main className="relative flex flex-col items-center justify-center bg-background px-6 py-10 sm:px-10">
        <div className="absolute top-5 right-5 flex items-center gap-2">
          <IconAction
            label={theme === 'dark' ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối'}
            variant="outline"
            onClick={toggleTheme}
          >
            {theme === 'dark' ? <Sun /> : <Moon />}
          </IconAction>
        </div>

        <div className="flex w-full max-w-md flex-col gap-6">
          <div className="flex items-center gap-2.5 lg:hidden">
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Navigation className="size-4" />
            </div>
            <span className="text-base font-semibold tracking-tight">SkyPermit UTM</span>
          </div>

          <Tabs
            value={authTab}
            onValueChange={(val) => setAuthTab(val as 'login' | 'register')}
            className="w-full"
          >
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="login">Đăng nhập</TabsTrigger>
              <TabsTrigger value="register">Đăng ký</TabsTrigger>
            </TabsList>

            <TabsContent value="login" className="pt-4">
              <form onSubmit={handleLogin} className="flex flex-col gap-5">
                <div className="flex flex-col gap-1">
                  <h2 className="text-xl font-semibold tracking-tight">Đăng nhập hệ thống</h2>
                  <p className="text-sm text-muted-foreground">
                    Quản lý phương tiện và kế hoạch bay của bạn.
                  </p>
                </div>

                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor="login-username">Tên đăng nhập</FieldLabel>
                    <Input
                      id="login-username"
                      autoComplete="username"
                      required
                      placeholder="vuong.operator"
                      value={loginUsername}
                      onChange={(e) => setLoginUsername(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="login-password">Mật khẩu</FieldLabel>
                    <Input
                      id="login-password"
                      type="password"
                      autoComplete="current-password"
                      required
                      placeholder="Nhập mật khẩu"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                    />
                  </Field>
                </FieldGroup>

                <Button type="submit" disabled={submitting} className="w-full">
                  {submitting ? 'Đang xử lý...' : 'Đăng nhập'}
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="register" className="pt-4">
              <form onSubmit={handleRegister} className="flex flex-col gap-5">
                <div className="flex flex-col gap-1">
                  <h2 className="text-xl font-semibold tracking-tight">Đăng ký người vận hành</h2>
                  <p className="text-sm text-muted-foreground">
                    Khai báo thông tin để bắt đầu đăng ký hoạt động bay.
                  </p>
                </div>

                <FieldSet>
                  <FieldLegend>Loại tài khoản</FieldLegend>
                  <RadioGroup
                    value={accountType}
                    onValueChange={(v) => setAccountType(v as AccountType)}
                    className="grid grid-cols-2 gap-3"
                  >
                    <label className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors has-[:checked]:border-primary has-[:checked]:bg-accent/50">
                      <RadioGroupItem value="INDIVIDUAL" id="acc-ind" />
                      <div className="flex flex-col">
                        <span className="flex items-center gap-1.5 text-sm font-medium">
                          <User className="size-3.5 text-muted-foreground" />
                          Cá nhân
                        </span>
                        <span className="text-xs text-muted-foreground">Khai thác độc lập</span>
                      </div>
                    </label>
                    <label className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors has-[:checked]:border-primary has-[:checked]:bg-accent/50">
                      <RadioGroupItem value="BUSINESS" id="acc-biz" />
                      <div className="flex flex-col">
                        <span className="flex items-center gap-1.5 text-sm font-medium">
                          <Building2 className="size-3.5 text-muted-foreground" />
                          Doanh nghiệp
                        </span>
                        <span className="text-xs text-muted-foreground">Tổ chức / công ty</span>
                      </div>
                    </label>
                  </RadioGroup>
                </FieldSet>

                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor="reg-username">Tên đăng nhập</FieldLabel>
                    <Input
                      id="reg-username"
                      pattern="[a-zA-Z0-9_.-]{3,50}"
                      minLength={3}
                      maxLength={50}
                      autoComplete="username"
                      required
                      placeholder="3–50 ký tự: chữ, số, dấu . _ -"
                      value={regForm.username}
                      onChange={(e) => updateReg('username', e.target.value)}
                    />
                  </Field>

                  {accountType === 'INDIVIDUAL' ? (
                    <>
                      <Field>
                        <FieldLabel htmlFor="reg-fullname">Họ và tên</FieldLabel>
                        <Input
                          id="reg-fullname"
                          maxLength={100}
                          autoComplete="name"
                          required
                          value={regForm.fullName}
                          onChange={(e) => updateReg('fullName', e.target.value)}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="reg-nid">CCCD / Hộ chiếu (không bắt buộc)</FieldLabel>
                        <Input
                          id="reg-nid"
                          maxLength={50}
                          value={regForm.nationalId}
                          onChange={(e) => updateReg('nationalId', e.target.value)}
                        />
                      </Field>
                    </>
                  ) : (
                    <>
                      <Field>
                        <FieldLabel htmlFor="reg-company">Tên doanh nghiệp</FieldLabel>
                        <Input
                          id="reg-company"
                          maxLength={255}
                          autoComplete="organization"
                          required
                          value={regForm.companyName}
                          onChange={(e) => updateReg('companyName', e.target.value)}
                        />
                      </Field>
                      <div className="grid grid-cols-2 gap-3">
                        <Field>
                          <FieldLabel htmlFor="reg-tax">Mã số thuế</FieldLabel>
                          <Input
                            id="reg-tax"
                            maxLength={50}
                            required
                            value={regForm.taxCode}
                            onChange={(e) => updateReg('taxCode', e.target.value)}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor="reg-rep">Người đại diện</FieldLabel>
                          <Input
                            id="reg-rep"
                            maxLength={100}
                            required
                            value={regForm.representative}
                            onChange={(e) => updateReg('representative', e.target.value)}
                          />
                        </Field>
                      </div>
                      <Field>
                        <FieldLabel htmlFor="reg-license">Giấy phép khai thác (tùy chọn)</FieldLabel>
                        <Input
                          id="reg-license"
                          maxLength={100}
                          value={regForm.licenseNumber}
                          onChange={(e) => updateReg('licenseNumber', e.target.value)}
                        />
                      </Field>
                    </>
                  )}

                  <Field>
                    <FieldLabel htmlFor="reg-address">Địa chỉ liên hệ</FieldLabel>
                    <Input
                      id="reg-address"
                      maxLength={255}
                      autoComplete="street-address"
                      required={accountType === 'BUSINESS'}
                      value={regForm.address}
                      onChange={(e) => updateReg('address', e.target.value)}
                    />
                  </Field>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="reg-email">Email</FieldLabel>
                      <Input
                        id="reg-email"
                        type="email"
                        maxLength={100}
                        autoComplete="email"
                        required
                        value={regForm.email}
                        onChange={(e) => updateReg('email', e.target.value)}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="reg-phone">Số điện thoại</FieldLabel>
                      <Input
                        id="reg-phone"
                        type="tel"
                        pattern="[0-9+ .-]{8,20}"
                        autoComplete="tel"
                        required
                        value={regForm.phone}
                        onChange={(e) => updateReg('phone', e.target.value)}
                      />
                    </Field>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="reg-pass">Mật khẩu</FieldLabel>
                      <Input
                        id="reg-pass"
                        type="password"
                        minLength={8}
                        maxLength={72}
                        autoComplete="new-password"
                        required
                        value={regForm.password}
                        onChange={(e) => updateReg('password', e.target.value)}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="reg-confirm">Xác nhận mật khẩu</FieldLabel>
                      <Input
                        id="reg-confirm"
                        type="password"
                        autoComplete="new-password"
                        required
                        value={regForm.confirmPassword}
                        onChange={(e) => updateReg('confirmPassword', e.target.value)}
                      />
                    </Field>
                  </div>
                  <FieldDescription>
                    Tài khoản mới nhận vai trò người vận hành (OPERATOR).
                  </FieldDescription>
                </FieldGroup>

                <Button type="submit" disabled={submitting} className="w-full">
                  {submitting ? 'Đang tạo tài khoản...' : 'Tạo tài khoản'}
                </Button>
              </form>
            </TabsContent>
          </Tabs>
        </div>
      </main>
    </div>
  )
}
