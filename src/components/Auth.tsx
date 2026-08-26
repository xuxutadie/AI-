import { useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import {
  Building2,
  GraduationCap,
  Key,
  Loader2,
  Phone,
  ShieldCheck,
  Sparkles,
  User
} from 'lucide-react';
import { AuthStatus } from '../types';
import { activateUser, adminLogin, registerUser } from '../services/api';
import ElectricBorder from './ElectricBorder';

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
    <div className="mx-auto my-0 md:m-auto flex flex-col items-center w-full min-w-0 max-w-[24rem] md:max-w-[560px] z-10 px-0 md:px-4 shrink-0">
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col items-center w-full min-w-0 mb-6 text-center"
      >
        <div className="inline-flex items-center gap-2 px-4 py-2 bg-white/10 backdrop-blur-md rounded-full text-white text-sm font-bold shadow-sm border border-white/20 mb-5">
          <span className="w-2 h-2 rounded-full bg-blue-400 opacity-90"></span>
          2026 EDITION
        </div>
        <h1 className="max-w-[340px] md:max-w-full text-3xl md:text-5xl font-black text-white drop-shadow-lg tracking-tight mb-3 leading-tight break-all">
          青少年人工智能核心素养练习系统
        </h1>
        <p className="max-w-[340px] md:max-w-full text-blue-100 font-medium text-sm md:text-lg leading-relaxed drop-shadow-md uppercase break-words">
          YOUTH AI CORE LITERACY PRACTICE SYSTEM
        </p>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full min-w-0"
      >
        <ElectricBorder color="#3b82f6" speed={1.5} chaos={0.15} borderRadius={32} className="w-full max-w-full min-w-0">
          <div className="w-full min-w-0 p-5 md:p-8 flex flex-col items-center">
            <div className="w-16 h-16 rounded-[1.25rem] bg-white/10 border border-white/20 shadow-[0_4px_20px_rgba(0,0,0,0.2)] flex items-center justify-center mb-4">
              <ShieldCheck className="w-8 h-8 text-blue-400 stroke-[2.5]" />
            </div>

            <div className="grid grid-cols-2 w-full bg-white/5 border border-white/10 rounded-2xl p-1 mb-5">
              <button
                type="button"
                onClick={() => setMode('student')}
                className={`py-2.5 rounded-xl text-sm font-bold transition-colors ${mode === 'student' ? 'bg-blue-600 text-white' : 'text-white/60 hover:text-white'}`}
              >
                学员注册激活
              </button>
              <button
                type="button"
                onClick={() => setMode('admin')}
                className={`py-2.5 rounded-xl text-sm font-bold transition-colors ${mode === 'admin' ? 'bg-blue-600 text-white' : 'text-white/60 hover:text-white'}`}
              >
                后台管理
              </button>
            </div>

            {mode === 'student' ? (
              <div className="w-full">
                <div className="text-center mb-5">
                  <h2 className="text-2xl font-black text-white mb-1.5 tracking-tight">注册并激活</h2>
                  <p className="text-slate-300 text-sm font-medium">请先填写学员信息，再使用手机号和授权码激活</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
                  <Field icon={<User className="w-4 h-4" />} label="学生姓名">
                    <input value={form.name} onChange={(e) => updateForm('name', e.target.value)} placeholder="例如：张三" className="auth-input" />
                  </Field>
                  <Field icon={<Phone className="w-4 h-4" />} label="手机号">
                    <input value={form.phone} onChange={(e) => updateForm('phone', e.target.value)} placeholder="用于绑定授权码" className="auth-input" />
                  </Field>
                  <Field icon={<Building2 className="w-4 h-4" />} label="学校">
                    <input value={form.school} onChange={(e) => updateForm('school', e.target.value)} placeholder="请输入学校名称" className="auth-input" />
                  </Field>
                  <Field icon={<GraduationCap className="w-4 h-4" />} label="年级">
                    <input value={form.grade} onChange={(e) => updateForm('grade', e.target.value)} placeholder="例如：五年级 / 初一" className="auth-input" />
                  </Field>
                  <Field icon={<Building2 className="w-4 h-4" />} label="班级">
                    <input value={form.className} onChange={(e) => updateForm('className', e.target.value)} placeholder="可选，例如：3班" className="auth-input" />
                  </Field>
                  <Field icon={<Key className="w-4 h-4" />} label="授权码">
                    <input
                      type="text"
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      placeholder="请输入授权码"
                      className="auth-input"
                      onKeyDown={(e) => e.key === 'Enter' && canActivate && handleActivate()}
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={handleRegister}
                    disabled={loading || !canRegister}
                    className="h-12 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold border border-white/10 transition-colors"
                  >
                    {isRegistered ? '更新注册信息' : '提交注册信息'}
                  </button>
                  <button
                    type="button"
                    onClick={handleActivate}
                    disabled={loading || !canActivate}
                    className="glow-button w-full disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <span className="glow-button-inner h-12 py-0">
                      {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <>立即激活 <Sparkles className="w-[1.15rem] h-[1.15rem] ml-2 text-blue-400" /></>}
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="w-full">
                <div className="text-center mb-5">
                  <h2 className="text-2xl font-black text-white mb-1.5 tracking-tight">后台管理登录</h2>
                  <p className="text-slate-300 text-sm font-medium">输入后台密码后，可生成授权码并查看学员数据</p>
                </div>
                <Field icon={<Key className="w-4 h-4" />} label="后台密码">
                  <input
                    type="password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="请输入后台密码"
                    className="auth-input"
                    onKeyDown={(e) => e.key === 'Enter' && adminPassword && handleAdminLogin()}
                  />
                </Field>
                <button
                  type="button"
                  onClick={handleAdminLogin}
                  disabled={loading || !adminPassword}
                  className="mt-4 glow-button w-full disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span className="glow-button-inner h-12 py-0">
                    {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : '进入后台'}
                  </span>
                </button>
              </div>
            )}

            {(message || errorMessage) && (
              <div className={`mt-4 w-full rounded-xl px-4 py-3 text-sm font-medium border ${errorMessage ? 'bg-red-500/10 text-red-300 border-red-500/30' : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'}`}>
                {errorMessage || message}
              </div>
            )}
          </div>
        </ElectricBorder>
      </motion.div>
    </div>
  );
}

function Field({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-white/70">
        {icon}
        {label}
      </span>
      {children}
    </label>
  );
}
