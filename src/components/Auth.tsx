import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  Building2,
  GraduationCap,
  Key,
  Loader2,
  Phone,
  User
} from 'lucide-react';
import { AuthStatus } from '../types';
import { activateUser, adminLogin, loginByName, registerUser } from '../services/api';

interface RegisterForm {
  name: string;
  phone: string;
  school: string;
  grade: string;
  className: string;
}

const initialForm: RegisterForm = {
  name: '',
  phone: '',
  school: '',
  grade: '',
  className: ''
};

const PHONE_PATTERN = /^1[3-9]\d{9}$/;

function readSavedAuth(): AuthStatus | null {
  try {
    return JSON.parse(localStorage.getItem('ai_quiz_auth') || 'null') as AuthStatus | null;
  } catch {
    return null;
  }
}

function isLicenseNeedRenew(status: AuthStatus | null): boolean {
  if (!status || status.type === 'ADMIN' || !status.userId || !status.licenseCodeId) return false;
  if (typeof status.remaining === 'number' && status.remaining <= 0) return true;
  if (status.expiresAt && new Date(status.expiresAt).getTime() < Date.now()) return true;
  return false;
}

function renewMessage(status: AuthStatus | null): string {
  if (status?.expiresAt && new Date(status.expiresAt).getTime() < Date.now()) {
    return '授权已过期，请输入新的授权码续期，原有练习记录不会丢失。';
  }
  return '当前授权次数已用完，请输入新的授权码续期，原有练习记录不会丢失。';
}

function reasonMessage(reason?: string): string {
  if (reason === 'EXPIRED') return '该手机号下的授权已过期，请输入新的授权码续期。';
  if (reason === 'DEPLETED') return '该手机号下的授权次数已用完，请输入新的授权码续期。';
  return '身份已确认，请输入授权码完成激活。';
}

type StudentView = 'login' | 'register' | 'activate';

export default function Auth({ onAuthSuccess }: { onAuthSuccess: (status: AuthStatus) => void }) {
  const savedAuth = readSavedAuth();
  const [form, setForm] = useState<RegisterForm>({
    ...initialForm,
    name: savedAuth?.user?.name || '',
    phone: savedAuth?.user?.phone || '',
    school: savedAuth?.user?.school || '',
    grade: savedAuth?.user?.grade || '',
    className: savedAuth?.user?.className || ''
  });
  const [code, setCode] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [topMode, setTopMode] = useState<'student' | 'admin'>('student');
  const [view, setView] = useState<StudentView>(isLicenseNeedRenew(savedAuth) ? 'activate' : 'login');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(isLicenseNeedRenew(savedAuth) ? renewMessage(savedAuth) : '');
  const [errorMessage, setErrorMessage] = useState('');

  const updateForm = (key: keyof RegisterForm, value: string) => {
    setForm(prev => ({ ...prev, [key]: value }));
  };

  const setError = (messageText: string) => {
    setErrorMessage(messageText);
    setMessage('');
  };

  const switchView = (next: StudentView) => {
    setView(next);
    setErrorMessage('');
    setMessage('');
  };

  const handleLogin = async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const data = await loginByName({ phone: form.phone.trim(), name: form.name.trim() });
      if (data.authStatus) {
        onAuthSuccess(data.authStatus);
        return;
      }
      if (data.needActivation) {
        setMessage(reasonMessage(data.reason));
        setView('activate');
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : '登录失败，请核对手机号和姓名');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      await registerUser(form);
      setMessage('注册信息已保存，请继续输入授权码激活。');
      setView('activate');
    } catch (error) {
      setError(error instanceof Error ? error.message : '注册失败，请检查信息');
    } finally {
      setLoading(false);
    }
  };

  const handleActivate = async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const data = await activateUser({ phone: form.phone.trim(), code });
      onAuthSuccess(data.authStatus);
    } catch (error) {
      setError(error instanceof Error ? error.message : '激活失败，请检查手机号和授权码');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminLogin = async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const data = await adminLogin(adminPassword);
      onAuthSuccess(data.authStatus);
    } catch (error) {
      setError(error instanceof Error ? error.message : '后台登录失败');
    } finally {
      setLoading(false);
    }
  };

  const canLogin = form.name.trim().length >= 2 && PHONE_PATTERN.test(form.phone.trim());
  const canRegister = Boolean(form.name.trim() && form.phone.trim() && form.school.trim() && form.grade.trim());
  const canActivate = PHONE_PATTERN.test(form.phone.trim()) && code.trim().length >= 4;

  return (
    <section
      aria-labelledby="auth-heading"
      className="w-full min-w-0 rounded-[1.25rem] border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl shadow-black/25 sm:p-7"
    >
      <div aria-label="身份选择" className="mb-5 grid w-full grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => { setTopMode('student'); setErrorMessage(''); setMessage(''); }}
          aria-pressed={topMode === 'student'}
          className={'rounded-lg px-2 py-2.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 ' + (topMode === 'student' ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
        >
          学员登录 / 注册
        </button>
        <button
          type="button"
          onClick={() => { setTopMode('admin'); setErrorMessage(''); setMessage(''); }}
          aria-pressed={topMode === 'admin'}
          className={'rounded-lg px-2 py-2.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 ' + (topMode === 'admin' ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
        >
          后台管理
        </button>
      </div>

      {topMode === 'student' ? (
        <>
          {view === 'login' && (
            <>
              <h2 id="auth-heading" className="text-2xl font-bold tracking-tight">学员登录</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                输入注册时的手机号和姓名，即可找回已激活的练习权限，无需重复填写学校信息。
              </p>

              <div className="mt-4 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
                <Field icon={<User className="h-4 w-4" />} label="学生姓名">
                  <input value={form.name} onChange={e => updateForm('name', e.target.value)} placeholder="例如：张三" className="auth-input" />
                </Field>
                <Field icon={<Phone className="h-4 w-4" />} label="手机号">
                  <input
                    value={form.phone}
                    onChange={e => updateForm('phone', e.target.value)}
                    placeholder="注册时使用的手机号"
                    inputMode="numeric"
                    className="auth-input"
                    onKeyDown={e => e.key === 'Enter' && canLogin && handleLogin()}
                  />
                </Field>
              </div>

              <button
                type="button"
                onClick={handleLogin}
                disabled={loading || !canLogin}
                className="auth-action auth-action-primary mt-5 w-full"
              >
                {loading ? <Loader2 aria-label="正在处理" className="h-5 w-5 animate-spin" /> : '登录并进入练习'}
              </button>

              <div className="mt-4 flex flex-col gap-2 text-sm">
                <button type="button" onClick={() => switchView('register')} className="text-left font-semibold text-blue-700 hover:underline">
                  新学员？填写信息并使用授权码激活
                </button>
                <button type="button" onClick={() => switchView('activate')} className="text-left font-semibold text-blue-700 hover:underline">
                  已有授权码，直接激活 / 续期
                </button>
              </div>
            </>
          )}

          {view === 'register' && (
            <>
              <h2 id="auth-heading" className="text-2xl font-bold tracking-tight">新学员注册</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">请先填写学员信息，再使用授权码激活。</p>

              <div className="mt-4 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
                <Field icon={<User className="h-4 w-4" />} label="学生姓名">
                  <input value={form.name} onChange={e => updateForm('name', e.target.value)} placeholder="例如：张三" className="auth-input" />
                </Field>
                <Field icon={<Phone className="h-4 w-4" />} label="手机号">
                  <input value={form.phone} onChange={e => updateForm('phone', e.target.value)} placeholder="用于绑定授权码和登录" inputMode="numeric" className="auth-input" />
                </Field>
                <Field icon={<Building2 className="h-4 w-4" />} label="学校">
                  <input value={form.school} onChange={e => updateForm('school', e.target.value)} placeholder="请输入学校名称" className="auth-input" />
                </Field>
                <Field icon={<GraduationCap className="h-4 w-4" />} label="年级">
                  <input value={form.grade} onChange={e => updateForm('grade', e.target.value)} placeholder="五年级 / 初一" className="auth-input" />
                </Field>
                <Field icon={<Building2 className="h-4 w-4" />} label="班级">
                  <input value={form.className} onChange={e => updateForm('className', e.target.value)} placeholder="可选，例如：3班" className="auth-input" />
                </Field>
              </div>

              <button
                type="button"
                onClick={handleRegister}
                disabled={loading || !canRegister}
                className="auth-action auth-action-primary mt-5 w-full"
              >
                {loading ? <Loader2 aria-label="正在处理" className="h-5 w-5 animate-spin" /> : '提交注册信息并下一步'}
              </button>

              <button type="button" onClick={() => switchView('login')} className="mt-3 text-sm font-semibold text-blue-700 hover:underline">
                已有账号？返回登录
              </button>
            </>
          )}

          {view === 'activate' && (
            <>
              <h2 id="auth-heading" className="text-2xl font-bold tracking-tight">授权激活 / 续期</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                首次激活，或次数用完、授权到期后，在这里输入授权码即可；练习记录仍绑定同一手机号。
              </p>

              <div className="mt-4 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
                <Field icon={<Phone className="h-4 w-4" />} label="手机号">
                  <input
                    value={form.phone}
                    onChange={e => updateForm('phone', e.target.value)}
                    placeholder="注册时使用的手机号"
                    inputMode="numeric"
                    className="auth-input"
                  />
                </Field>
                <Field icon={<Key className="h-4 w-4" />} label="授权码">
                  <input
                    type="text"
                    value={code}
                    onChange={e => setCode(e.target.value.toUpperCase())}
                    placeholder="请输入授权码"
                    className="auth-input"
                    onKeyDown={e => e.key === 'Enter' && canActivate && handleActivate()}
                  />
                </Field>
              </div>

              <button
                type="button"
                onClick={handleActivate}
                disabled={loading || !canActivate}
                className="auth-action auth-action-primary mt-5 w-full"
              >
                {loading ? <Loader2 aria-label="正在处理" className="h-5 w-5 animate-spin" /> : '立即激活 / 续期'}
              </button>

              <div className="mt-4 flex flex-col gap-2 text-sm">
                <button type="button" onClick={() => switchView('login')} className="text-left font-semibold text-blue-700 hover:underline">
                  返回学员登录
                </button>
                <button type="button" onClick={() => switchView('register')} className="text-left font-semibold text-blue-700 hover:underline">
                  新学员请先填写注册信息
                </button>
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <h2 id="auth-heading" className="text-2xl font-bold tracking-tight">后台管理登录</h2>
          <p className="mb-4 mt-1.5 text-sm leading-relaxed text-slate-600">输入后台密码后，可生成授权码并查看学员数据。</p>
          <Field icon={<Key className="h-4 w-4" />} label="后台密码">
            <input
              type="password"
              value={adminPassword}
              onChange={e => setAdminPassword(e.target.value)}
              placeholder="请输入后台密码"
              className="auth-input"
              onKeyDown={e => e.key === 'Enter' && adminPassword && handleAdminLogin()}
            />
          </Field>
          <button
            type="button"
            onClick={handleAdminLogin}
            disabled={loading || !adminPassword}
            className="auth-action auth-action-primary mt-4 w-full"
          >
            {loading ? <Loader2 aria-label="正在处理" className="h-5 w-5 animate-spin" /> : '进入后台'}
          </button>
        </>
      )}

      {(message || errorMessage) && (
        <div
          role={errorMessage ? 'alert' : 'status'}
          className={'mt-4 rounded-lg border px-3 py-2.5 text-sm font-medium ' + (errorMessage ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800')}
        >
          {errorMessage || message}
        </div>
      )}
    </section>
  );
}

function Field({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
        <span aria-hidden="true" className="text-slate-500">{icon}</span>
        {label}
      </span>
      {children}
    </label>
  );
}
