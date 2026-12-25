import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, BookOpen, ClipboardList, Copy, Download, FileJson, Key, Loader2, MonitorPlay, RefreshCw, Search, ShieldCheck, Star, Users } from 'lucide-react';
import {
  createLicenseCodes,
  listLicenseCodes,
  listPracticeRecords,
  listUsers,
  updateUserExpertStatus
} from '../services/api';
import type { IssuableLicenseType, LicenseCodeRecord, PracticeRecord } from '../services/api';
import type { UserProfile } from '../types';

type Tab = 'codes' | 'users' | 'records' | 'expert';
type UserWithStats = UserProfile & {
  licenseCodes: LicenseCodeRecord[];
  _count: { practiceRecords: number };
};

const licenseTypeLabel: Record<string, string> = {
  PAID_5: '5次卡',
  UNLIMITED_1Y: '年卡',
  PK_SPECIAL: 'PK 专项码',
  ADMIN: '管理员'
};

export default function AdminPanel({ onExit, onOpenPkTeacher }: { onExit: () => void; onOpenPkTeacher?: () => void }) {
  const [activeTab, setActiveTab] = useState<Tab>('codes');
  const [codes, setCodes] = useState<LicenseCodeRecord[]>([]);
  const [users, setUsers] = useState<UserWithStats[]>([]);
  const [records, setRecords] = useState<PracticeRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [recordFilter, setRecordFilter] = useState<'all' | 'pk' | 'normal'>('all');
  const [recordSearch, setRecordSearch] = useState('');
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const filteredUsers = users.filter(user => {
    const keyword = userSearch.trim().toLowerCase();
    if (!keyword) return true;
    return [user.name, user.phone, user.school, user.grade, user.className || '']
      .some(value => value.toLowerCase().includes(keyword));
  });

  const loadData = async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const [codeRes, userRes, recordRes] = await Promise.all([
        listLicenseCodes(),
        listUsers(),
        listPracticeRecords()
      ]);
      setCodes(codeRes.data);
      setUsers(userRes.data);
      setRecords(recordRes.data);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '后台数据加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleGenerate = async (type: IssuableLicenseType) => {
    setLoading(true);
    setMessage('');
    setErrorMessage('');
    try {
      const result = await createLicenseCodes(type, 1);
      setCodes(prev => [...result.data, ...prev]);
      setMessage(`已生成 ${licenseTypeLabel[type]}：${result.data[0]?.code}`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '授权码生成失败');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (code: string) => {
    await navigator.clipboard.writeText(code);
    setMessage(`已复制：${code}`);
  };

  const handleToggleExpert = async (user: UserWithStats) => {
    setLoading(true);
    setMessage('');
    setErrorMessage('');
    try {
      const result = await updateUserExpertStatus(user.id, !user.isExpert);
      setUsers(prev => prev.map(item => item.id === user.id ? result.user : item));
      setMessage(`${result.user.name} 已${result.user.isExpert ? '升级为专家账号' : '取消专家权限'}`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '专家权限更新失败');
    } finally {
      setLoading(false);
    }
  };

  const filteredRecords = records.filter(record => {
    if (recordFilter === 'pk' && record.track !== 'PK') return false;
    if (recordFilter === 'normal' && record.track === 'PK') return false;
    const keyword = recordSearch.trim().toLowerCase();
    if (keyword) {
      const roomCode = typeof record.resultSummary?.roomCode === 'string' ? record.resultSummary.roomCode : '';
      const haystack = [record.user?.name, record.user?.phone, roomCode]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(keyword)) return false;
    }
    return true;
  });

  const handleExportRecordsCsv = () => {
    const header = ['时间', '姓名', '手机号', '类型', '学段', '分数', '满分', '答题数', '用时秒', '名次', '房间号', '房间人数'];
    const rows = filteredRecords.map(record => {
      const summary = record.resultSummary ?? {};
      return [
        new Date(record.createdAt).toLocaleString(),
        record.user?.name || '',
        record.user?.phone || '',
        record.track === 'PK' ? 'PK对战' : record.track,
        record.studentGroup === 'PRIMARY' ? '小学' : '初中',
        record.score,
        record.totalScore,
        record.questionCount,
        record.durationSec ?? '',
        typeof summary.rank === 'number' ? summary.rank : '',
        typeof summary.roomCode === 'string' ? summary.roomCode : '',
        typeof summary.playerCount === 'number' ? summary.playerCount : ''
      ];
    });
    const csv = [header, ...rows]
      .map(cols => cols.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `练习记录_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      className="w-full h-full flex flex-col max-w-6xl mx-auto px-4 md:px-0"
    >
      <div className="glass-panel p-4 md:p-6 rounded-2xl flex items-center justify-between mb-5 bg-white/10 border-white/20 text-white shadow-lg mt-4 shrink-0">
        <div className="flex items-center min-w-0">
          <div className="w-11 h-11 md:w-12 md:h-12 rounded-xl bg-white/10 flex items-center justify-center mr-3 md:mr-4 shadow-sm border border-white/10 shrink-0">
            <ShieldCheck className="w-6 h-6 text-blue-400" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl md:text-2xl font-black tracking-widest drop-shadow-md">后台管理</h1>
            <p className="text-white/60 text-xs md:text-sm font-medium">授权码、学员与练习记录管理</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onOpenPkTeacher && (
            <button
              onClick={onOpenPkTeacher}
              className="inline-flex items-center gap-2 px-3 md:px-4 py-2 text-emerald-200 bg-emerald-500/10 rounded-lg border border-emerald-400/30 hover:bg-emerald-500/20 transition-colors text-sm font-bold"
              title="进入 PK 教师观战看板"
            >
              <MonitorPlay className="w-4 h-4" />
              <span className="hidden md:inline">PK 看板</span>
            </button>
          )}
          <button
            onClick={loadData}
            className="p-2 md:px-4 md:py-2 text-white/70 hover:text-white bg-white/5 rounded-lg border border-white/10 hover:bg-white/10 transition-colors"
            title="刷新"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={onExit}
            className="text-white/70 hover:text-white flex items-center transition-colors px-3 md:px-4 py-2 bg-white/5 rounded-lg border border-white/10 hover:bg-white/10"
          >
            <ArrowLeft className="w-4 h-4 md:mr-2" />
            <span className="hidden md:inline">返回系统</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4 shrink-0">
        <TabButton active={activeTab === 'codes'} icon={<Key className="w-4 h-4" />} label="授权码" onClick={() => setActiveTab('codes')} />
        <TabButton active={activeTab === 'users'} icon={<Users className="w-4 h-4" />} label="学员" onClick={() => setActiveTab('users')} />
        <TabButton active={activeTab === 'records'} icon={<ClipboardList className="w-4 h-4" />} label="记录" onClick={() => setActiveTab('records')} />
        <TabButton active={activeTab === 'expert'} icon={<BookOpen className="w-4 h-4" />} label="专家题库" onClick={() => setActiveTab('expert')} />
      </div>

      {(message || errorMessage) && (
        <div className={`mb-4 rounded-xl px-4 py-3 text-sm font-medium border shrink-0 ${errorMessage ? 'bg-red-500/10 text-red-300 border-red-500/30' : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'}`}>
          {errorMessage || message}
        </div>
      )}

      {activeTab === 'codes' && (
        <div className="grid grid-cols-1 auto-rows-max gap-5 flex-1 min-h-0 overflow-y-auto custom-scrollbar lg:grid-cols-3 lg:auto-rows-fr lg:overflow-hidden">
          <div className="space-y-4 lg:overflow-y-auto custom-scrollbar">
            <ActionCard title="基础授权" desc="5次练习，可按次扣减" color="blue" onClick={() => handleGenerate('PAID_5')} disabled={loading} />
            <ActionCard title="高级授权" desc="1年无限次练习" color="amber" onClick={() => handleGenerate('UNLIMITED_1Y')} disabled={loading} />
            <ActionCard title="PK 专项授权" desc="专用于双人 PK 对战，不限场次" color="rose" onClick={() => handleGenerate('PK_SPECIAL')} disabled={loading} />
          </div>

          <div className="lg:col-span-2 glass-card p-5 flex flex-col min-h-0">
            <PanelTitle title="已生成授权码" count={codes.length} />
            <div className="flex-1 overflow-y-auto pr-2 space-y-3 custom-scrollbar">
              {codes.length === 0 ? (
                <EmptyState text="暂无授权码" />
              ) : (
                codes.map(record => (
                  <div key={record.id} className="flex items-center justify-between gap-3 p-4 bg-white/5 border border-white/10 rounded-xl">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="px-2 py-0.5 text-xs font-bold rounded-md border bg-blue-500/20 text-blue-300 border-blue-500/30">
                          {licenseTypeLabel[record.type] || record.type}
                        </span>
                        <span className="text-white font-mono font-bold tracking-wider break-all">{record.code}</span>
                      </div>
                      <div className="text-xs text-white/45 font-medium">
                        剩余：{record.remaining === 999 ? '无限' : record.remaining} · {record.user ? `绑定：${record.user.name} ${record.user.phone}` : '未绑定'}
                      </div>
                    </div>
                    <button onClick={() => handleCopy(record.code)} className="p-2 text-white/50 hover:text-blue-400 hover:bg-blue-500/20 rounded-lg transition-colors shrink-0" title="复制">
                      <Copy className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'users' && (
        <div className="glass-card p-5 flex flex-col flex-1 min-h-0">
          <PanelTitle title="学员列表" count={filteredUsers.length} />
          <div className="relative mb-4 shrink-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" />
            <input
              value={userSearch}
              onChange={(event) => setUserSearch(event.target.value)}
              placeholder="搜索姓名、手机号、学校或年级"
              className="w-full bg-white/5 border border-white/10 rounded-xl pl-10 pr-3 py-3 text-sm text-white outline-none transition-all placeholder:text-white/30 focus:border-blue-400/50 focus:bg-white/10 focus:ring-4 focus:ring-blue-500/20"
            />
          </div>
          <div className="flex-1 overflow-y-auto pr-2 space-y-3 custom-scrollbar">
            {filteredUsers.length === 0 ? (
              <EmptyState text="暂无学员注册" />
            ) : (
              filteredUsers.map(user => (
                <div key={user.id} className="grid grid-cols-1 md:grid-cols-[1.1fr_1.6fr_0.8fr_auto] gap-3 p-4 bg-white/5 border border-white/10 rounded-xl">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-white font-bold">{user.name}</span>
                      {user.isExpert && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-xs font-bold">
                          <Star className="w-3 h-3" />
                          专家
                        </span>
                      )}
                    </div>
                    <div className="text-white/50 text-sm">{user.phone}</div>
                  </div>
                  <div className="text-white/70 text-sm">
                    {user.school} · {user.grade}{user.className ? ` · ${user.className}` : ''}
                  </div>
                  <div className="text-blue-200 text-sm font-medium md:text-right">
                    练习 {user._count.practiceRecords} 次
                  </div>
                  <button
                    onClick={() => handleToggleExpert(user)}
                    disabled={loading}
                    className={`h-10 px-4 rounded-xl text-sm font-bold border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${user.isExpert ? 'bg-white/5 text-white/60 border-white/10 hover:text-white hover:bg-white/10' : 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500/50'}`}
                  >
                    {user.isExpert ? '取消专家' : '升级专家'}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === 'records' && (
        <div className="glass-card p-5 flex flex-col flex-1 min-h-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <PanelTitle title="练习 / PK 记录" count={filteredRecords.length} />
            <button
              onClick={handleExportRecordsCsv}
              disabled={filteredRecords.length === 0}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm font-bold text-white/80 hover:bg-white/10 disabled:opacity-40"
            >
              <Download className="h-4 w-4" /> 导出 CSV
            </button>
          </div>

          <div className="mb-4 flex flex-wrap items-center gap-2 shrink-0">
            {([
              ['all', '全部'],
              ['pk', 'PK 对战'],
              ['normal', '普通练习']
            ] as const).map(([value, label]) => (
              <button
                key={value}
                onClick={() => setRecordFilter(value)}
                className={
                  'h-9 rounded-lg px-3 text-sm font-bold border transition-colors ' +
                  (recordFilter === value
                    ? 'bg-blue-600 text-white border-blue-400/50'
                    : 'bg-white/5 text-white/60 border-white/10 hover:text-white hover:bg-white/10')
                }
              >
                {label}
              </button>
            ))}
            <div className="relative min-w-[14rem] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
              <input
                value={recordSearch}
                onChange={event => setRecordSearch(event.target.value)}
                placeholder="搜索姓名、手机号或 PK 房间号"
                className="w-full rounded-xl border border-white/10 bg-white/5 py-2 pl-9 pr-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-blue-400/50 focus:bg-white/10"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto pr-2 space-y-3 custom-scrollbar">
            {filteredRecords.length === 0 ? (
              <EmptyState text="暂无符合条件的记录" />
            ) : (
              filteredRecords.map(record => {
                const summary = record.resultSummary ?? {};
                const rank = typeof summary.rank === 'number' ? summary.rank : null;
                const roomCode = typeof summary.roomCode === 'string' ? summary.roomCode : null;
                const playerCount = typeof summary.playerCount === 'number' ? summary.playerCount : null;
                const durationText = record.durationSec
                  ? `${Math.floor(record.durationSec / 60)}分${record.durationSec % 60}秒`
                  : null;
                return (
                  <div key={record.id} className="grid grid-cols-1 gap-3 p-4 bg-white/5 border border-white/10 rounded-xl md:grid-cols-[1.3fr_1.4fr_1fr]">
                    <div>
                      <div className="text-white font-bold">{record.user?.name || '未知学员'}</div>
                      <div className="text-white/50 text-sm">{record.user?.phone}</div>
                      <div className="text-white/35 text-xs">{new Date(record.createdAt).toLocaleString()}</div>
                    </div>
                    <div className="text-white/70 text-sm">
                      {record.track === 'PK' ? (
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md border border-rose-400/30 bg-rose-500/15 px-2 py-0.5 text-xs font-bold text-rose-200">
                            多人 PK
                          </span>
                          {rank !== null && (
                            <span className="font-bold text-amber-200">第 {rank} 名</span>
                          )}
                          {playerCount !== null && <span className="text-white/50">{playerCount} 人房</span>}
                          {roomCode && <span className="font-mono text-white/45">房号 {roomCode}</span>}
                          {durationText && <span className="text-white/45">用时 {durationText}</span>}
                        </span>
                      ) : (
                        <span>
                          {record.track} · {record.studentGroup === 'PRIMARY' ? '小学' : '初中'}
                        </span>
                      )}
                    </div>
                    <div className="text-amber-200 text-sm font-bold md:text-right">
                      {record.score}/{record.totalScore} 分
                      <div className="text-white/45 text-xs font-medium">答 {record.questionCount} 题</div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {activeTab === 'expert' && (
        <div className="glass-card p-5 flex flex-col flex-1 min-h-0">
          <PanelTitle title="专家题库通道" count={0} />
          <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
            <div className="min-h-[320px] flex flex-col items-center justify-center text-center px-4">
              <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center mb-5">
                <FileJson className="w-8 h-8 text-emerald-300" />
              </div>
              <h3 className="text-xl font-black text-white mb-2">专家题库内容待添加</h3>
              <p className="max-w-xl text-white/60 text-sm md:text-base leading-relaxed mb-5">
                这里已预留专家题库管理入口，后续可以把付费题目接入到专家题库数据文件，或继续扩展为后台在线录入。
              </p>
              <div className="w-full max-w-xl rounded-2xl bg-white/5 border border-white/10 p-4 text-left">
                <div className="text-white/50 text-xs font-bold mb-2">预留添加位置</div>
                <div className="font-mono text-sm text-emerald-100 break-all">src/data/expertQuestions.json</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}

function TabButton({ active, icon, label, onClick }: { active: boolean; icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`h-11 rounded-xl flex items-center justify-center gap-2 text-sm font-bold border transition-colors ${active ? 'bg-blue-600 text-white border-blue-400/50' : 'bg-white/5 text-white/60 border-white/10 hover:text-white hover:bg-white/10'}`}
    >
      {icon}
      {label}
    </button>
  );
}

function ActionCard({ title, desc, color, onClick, disabled }: { title: string; desc: string; color: 'blue' | 'amber' | 'rose'; onClick: () => void; disabled: boolean }) {
  const buttonClass = {
    blue: 'bg-blue-600 hover:bg-blue-500 border-blue-500/50',
    amber: 'bg-amber-600 hover:bg-amber-500 border-amber-500/50',
    rose: 'bg-rose-700 hover:bg-rose-600 border-rose-500/50'
  }[color];

  return (
    <div className="glass-card p-5">
      <h3 className="text-lg font-bold text-white mb-1">{title}</h3>
      <p className="text-white/60 text-sm mb-4">{desc}</p>
      <button
        onClick={onClick}
        disabled={disabled}
        className={`w-full py-3 text-white font-bold rounded-xl active:scale-95 transition-all flex items-center justify-center border disabled:opacity-50 disabled:cursor-not-allowed ${buttonClass}`}
      >
        {disabled ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Key className="w-4 h-4 mr-2" />}
        生成授权码
      </button>
    </div>
  );
}

function PanelTitle({ title, count }: { title: string; count: number }) {
  return (
    <div className="flex items-center justify-between mb-4 shrink-0">
      <h3 className="text-xl font-bold text-white drop-shadow-md">{title}</h3>
      <span className="text-white/50 text-sm">共 {count} 条</span>
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-white/40">
      <ShieldCheck className="w-12 h-12 mb-4 opacity-50" />
      <p className="font-medium">{text}</p>
    </div>
  );
}
