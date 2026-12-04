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
import { activateUser, adminLogin, registerUser } from '../services/api';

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

export default function Auth({ onAuthSuccess }: { onAuthSuccess: (status: AuthStatus) => void }) {
  const [form, setForm] = useState<RegisterForm>(initialForm);
  const [code, setCode] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [isRegistered, setIsRegistered] = useState(false);
  const [mode, setMode] = useState<'student' | 'admin'>('student');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const updateForm = (key: keyof RegisterForm, value: string) => {
    setForm(prev => ({ ...prev, [key]: value }));
  };

  const setError = (messageText: string) => {
    setErrorMessage(messageText);
    setMessage('');
  };

  const handleRegister = async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      await registerUser(form);
      setIsRegistered(true);
      setMessage('注册信息已保存，请继续输入授权码激活。');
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
      const data = await activateUser({ phone: form.phone, code });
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

  const canRegister = form.name.trim() && form.phone.trim() && form.school.trim() && form.grade.trim();
  const canActivate = isRegistered && form.phone.trim() && code.trim();

  return (
    <section
      aria-labelledby="auth-heading"
      className="w-full min-w-0 rounded-[1.25rem] border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl shadow-black/25 sm:p-7"
    >
      <div aria-label="身份选择" className="mb-5 grid w-full grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => setMode('student')}
          aria-pressed={mode === 'student'}
          className={'rounded-lg px-2 py-2.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 ' + (mode === 'student' ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
        >
          学员注册激活
        </button>
        <button
          type="button"
          onClick={() => setMode('admin')}
          aria-pressed={mode === 'admin'}
          className={'rounded-lg px-2 py-2.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 ' + (mode === 'admin' ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
        >
          后台管理
        </button>
      </div>

      {mode === 'student' ? (
        <>
          <h2 id="auth-heading" className="text-2xl font-bold tracking-tight">注册并激活</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">请先填写学员信息，再使用手机号和授权码激活。</p>

          <div className="mt-4 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
            <Field icon={<User className="h-4 w-4" />} label="学生姓名">
              <input value={form.name} onChange={e => updateForm('name', e.target.value)} placeholder="例如：张三" className="auth-input" />
            </Field>
            <Field icon={<Phone className="h-4 w-4" />} label="手机号">
              <input value={form.phone} onChange={e => updateForm('phone', e.target.value)} placeholder="用于绑定授权码" className="auth-input" />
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

          <div className="mt-5 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
            <button
              type="button"
              onClick={handleRegister}
              disabled={loading || !canRegister}
              className={'auth-action ' + (isRegistered ? 'auth-action-secondary' : 'auth-action-primary')}
            >
              {isRegistered ? '更新注册信息' : '提交注册信息'}
            </button>
            <button
              type="button"
              onClick={handleActivate}
              disabled={loading || !canActivate}
              className={'auth-action ' + (isRegistered ? 'auth-action-primary' : 'auth-action-secondary')}
            >
              {loading ? <Loader2 aria-label="正在处理" className="h-5 w-5 animate-spin" /> : '立即激活'}
            </button>
          </div>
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
            className="auth-action auth-action-primary mt-4"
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
