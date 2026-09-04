﻿﻿﻿﻿import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { LogOut, GraduationCap, Rocket, Settings, ArrowLeft, Brain, Crown, MessageCircle, type LucideIcon } from 'lucide-react';
import { AuthStatus } from '../types';
import ElectricBorder from './ElectricBorder';
import { adminLogin } from '../services/api';

type PracticeTrack = 'track1' | 'track2' | 'track3';
type SelectableTrack = PracticeTrack | 'expert';

type CardStyle = {
  title: string;
  subtitle: string;
  color: string;
  icon: LucideIcon;
  iconColor: string;
  bgColor: string;
  borderColor: string;
  shadowColor: string;
  energyColor: string;
  energyBg: string;
  energyBorder: string;
};

type StageCard = CardStyle & {
  id: 'primary' | 'junior' | 'senior';
  group: 'primary' | 'junior';
  track: PracticeTrack;
};

type ExpertCard = CardStyle & {
  id: 'expert';
};

const EXPERT_PRICE = '49.9';
const ADMIN_WECHAT = 'XXXXXXXXX';

export default function Selection({ 
  authStatus, 
  onStart, 
  onAdmin,
  onLogout 
}: { 
  authStatus: AuthStatus; 
  onStart: (group: 'primary' | 'junior', track: PracticeTrack) => void;
  onAdmin: () => void;
  onLogout: () => void;
}) {
  const [selectedTrack, setSelectedTrack] = useState<SelectableTrack | null>(null);
  const [showAdmin, setShowAdmin] = useState(false);
  const [adminCode, setAdminCode] = useState('');
  const [adminLoading, setAdminLoading] = useState(false);
  const [copyMessage, setCopyMessage] = useState('');
  const isExpertUnlocked = authStatus.type === 'ADMIN' || Boolean(authStatus.isExpert);

  const tracks: Array<StageCard | ExpertCard> = [
    {
      id: 'primary',
      title: '小学',
      subtitle: '小学组题库整合',
      color: '#8b5cf6',
      icon: GraduationCap,
      iconColor: 'text-purple-400',
      bgColor: 'bg-purple-500/20',
      borderColor: 'border-purple-400/30',
      shadowColor: 'shadow-[0_0_30px_rgba(139,92,246,0.2)]',
      energyColor: 'text-purple-300',
      energyBg: 'bg-purple-500/20',
      energyBorder: 'border-purple-500/30',
      group: 'primary',
      track: 'track1'
    },
    {
      id: 'junior',
      title: '初中',
      subtitle: '初中组题库整合',
      color: '#f59e0b',
      icon: Brain,
      iconColor: 'text-amber-400',
      bgColor: 'bg-amber-500/20',
      borderColor: 'border-amber-400/30',
      shadowColor: 'shadow-[0_0_30px_rgba(245,158,11,0.2)]',
      energyColor: 'text-amber-300',
      energyBg: 'bg-amber-500/20',
      energyBorder: 'border-amber-500/30',
      group: 'junior',
      track: 'track2'
    },
    {
      id: 'senior',
      title: '高中',
      subtitle: '高中综合挑战',
      color: '#3b82f6',
      icon: Rocket,
      iconColor: 'text-blue-400',
      bgColor: 'bg-blue-500/20',
      borderColor: 'border-blue-400/30',
      shadowColor: 'shadow-[0_0_30px_rgba(59,130,246,0.2)]',
      energyColor: 'text-blue-300',
      energyBg: 'bg-blue-500/20',
      energyBorder: 'border-blue-500/30',
      group: 'junior',
      track: 'track3'
    },
    {
      id: 'expert',
      title: '专家题库',
      subtitle: '付费专项提升',
      color: '#10b981',
      icon: Crown,
      iconColor: 'text-emerald-300',
      bgColor: 'bg-emerald-500/20',
      borderColor: 'border-emerald-400/30',
      shadowColor: 'shadow-[0_0_30px_rgba(16,185,129,0.2)]',
      energyColor: 'text-emerald-200',
      energyBg: 'bg-emerald-500/20',
      energyBorder: 'border-emerald-500/30'
    }
  ];

  const handleAdminEnter = async () => {
    setAdminLoading(true);
    try {
      await adminLogin(adminCode);
      onAdmin();
    } catch (error) {
      alert(error instanceof Error ? error.message : '后台密码错误');
    } finally {
      setAdminLoading(false);
    }
  };

  const handleStart = (group: 'primary' | 'junior') => {
    if (selectedTrack && selectedTrack !== 'expert') {
      onStart(group, selectedTrack);
    }
  };

  const handleCopyWechat = async () => {
    try {
      await navigator.clipboard.writeText(ADMIN_WECHAT);
      setCopyMessage('微信号已复制');
    } catch {
      setCopyMessage('请手动复制微信号');
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      className="w-full min-h-full flex flex-col px-4 md:h-full md:px-0"
    >
      <nav className="flex items-center justify-end glass-panel bg-white/20 text-white px-6 py-4 rounded-2xl mb-4 md:mb-8 mt-4 shrink-0">
        <button onClick={onLogout} className="text-white/80 hover:text-white transition-colors flex items-center text-sm font-medium bg-white/10 px-4 py-2 rounded-xl hover:bg-white/20 shrink-0">
          <LogOut className="w-4 h-4 md:mr-2" />
          <span className="hidden md:inline">退出登录</span>
        </button>
      </nav>

      <div className="flex flex-col items-center justify-center py-2 md:flex-1 md:py-4 md:min-h-0 relative">
        <AnimatePresence mode="wait">
          {!selectedTrack ? (
            <motion.div
              key="track-selection"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="w-full flex flex-col items-center md:h-full md:overflow-y-auto md:custom-scrollbar md:pr-2"
            >
              <h2 className="text-2xl md:text-3xl font-black text-white mb-6 md:mb-8 text-center">选择学段</h2>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 w-full max-w-5xl md:flex-1 md:min-h-0">
                {tracks.map((track) => (
                  <ElectricBorder 
                    key={track.id}
                    color={track.color} 
                    speed={1} 
                    chaos={0.12} 
                    borderRadius={32} 
                    className="cursor-pointer min-h-[180px] md:h-full"
                  >
                    <motion.div
                      whileHover={{ y: -5 }}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => {
                        setCopyMessage('');
                        if (track.id === 'expert') {
                          setSelectedTrack('expert');
                          return;
                        }
                        onStart(track.group, track.track);
                      }}
                      className="w-full h-full p-4 md:p-6 group flex flex-col items-center text-center justify-center relative overflow-hidden"
                    >
                      <div className={`w-14 h-14 md:w-16 md:h-16 rounded-2xl md:rounded-3xl ${track.bgColor} border ${track.borderColor} flex items-center justify-center mb-3 md:mb-5 group-hover:scale-110 transition-transform ${track.shadowColor} shrink-0`}>
                        <track.icon className={`w-7 h-7 md:w-8 md:h-8 ${track.iconColor}`} />
                      </div>
                      <h3 className="text-lg md:text-xl font-black text-white mb-1 tracking-wide">{track.title}</h3>
                      <p className={`${track.energyColor}/80 text-[10px] md:text-xs mb-3 md:mb-4`}>{track.subtitle}</p>
                    </motion.div>
                  </ElectricBorder>
                ))}
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="group-selection"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="w-full h-full flex flex-col items-center"
            >
              <div className="flex flex-col items-center w-full max-w-4xl mb-6 md:mb-8">
                <div className="flex items-center justify-between w-full mb-4">
                  <button
                    onClick={() => {
                      setSelectedTrack(null);
                      setCopyMessage('');
                    }}
                    className="text-white/70 hover:text-white flex items-center text-sm font-medium transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4 mr-2" />
                    返回学段选择
                  </button>
                  <div className="w-24"></div>
                </div>
                <h2 className="text-2xl md:text-3xl font-black text-white text-center">
                  {selectedTrack === 'track1' ? '基础知识训练' : 
                   selectedTrack === 'track2' ? '工具应用问答' : 
                   selectedTrack === 'track3' ? '高中' :
                   '专家题库'}
                </h2>
                <p className="text-white/60 text-sm md:text-base mt-2 text-center">
                  {selectedTrack === 'expert' ? (isExpertUnlocked ? '专家账号已开通，题库内容稍后添加' : '专家题库为付费内容，请联系管理员开通') :
                   selectedTrack === 'track3' ? '点击下方按钮立即开始挑战' : 
                   '请选择您的学段以开始练习'}
                </p>
              </div>

              <div className={`grid ${selectedTrack === 'track3' || selectedTrack === 'expert' ? 'grid-cols-1 max-w-xl' : 'grid-cols-1 md:grid-cols-2 max-w-4xl'} gap-4 md:gap-8 w-full flex-1 min-h-0`}>
                {selectedTrack === 'expert' ? (
                  <ElectricBorder color="#10b981" speed={1} chaos={0.12} borderRadius={32} className="h-full">
                    <motion.div
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="w-full h-full p-5 md:p-8 flex flex-col items-center text-center justify-center"
                    >
                      <div className="w-16 h-16 md:w-24 md:h-24 rounded-2xl md:rounded-3xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center mb-4 md:mb-7 shadow-[0_0_30px_rgba(16,185,129,0.2)] shrink-0">
                        <Crown className="w-8 h-8 md:w-12 md:h-12 text-emerald-300" />
                      </div>
                      <p className="text-emerald-100/70 text-sm font-bold tracking-wider mb-2">EXPERT QUESTION BANK</p>
                      <h3 className="text-2xl md:text-3xl font-black text-white mb-3 tracking-wide">专家题库</h3>
                      <div className="text-white mb-5">
                        {isExpertUnlocked ? (
                          <span className="inline-flex items-center rounded-full bg-emerald-500/15 border border-emerald-400/30 px-4 py-2 text-sm font-bold text-emerald-100">
                            专家账号已开通
                          </span>
                        ) : (
                          <>
                            <span className="text-4xl md:text-5xl font-black">¥{EXPERT_PRICE}</span>
                            <span className="text-white/60 text-sm ml-2">一次开通</span>
                          </>
                        )}
                      </div>
                      <div className="w-full rounded-2xl bg-white/10 border border-white/10 px-4 py-4 mb-4 text-left">
                        <div className="mb-4 rounded-xl bg-emerald-500/10 border border-emerald-400/20 px-3 py-2 text-sm font-medium text-emerald-100">
                          {isExpertUnlocked ? '你已拥有专家题库权限，题库内容添加后会在这里开放。' : '题库内容稍后添加，系统已保留专家题库入口。'}
                        </div>
                        {!isExpertUnlocked && (
                          <div className="flex items-start gap-3">
                            <MessageCircle className="w-5 h-5 text-emerald-300 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-white font-bold text-sm md:text-base">支付方式：联系管理员</p>
                              <p className="text-emerald-100/80 text-sm md:text-base mt-1 break-all">管理员微信：{ADMIN_WECHAT}</p>
                            </div>
                          </div>
                        )}
                      </div>
                      {!isExpertUnlocked && (
                        <button
                          type="button"
                          onClick={handleCopyWechat}
                          className="w-full rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 px-4 py-3 text-sm font-bold text-emerald-100 transition-colors"
                        >
                          复制管理员微信
                        </button>
                      )}
                      {copyMessage && (
                        <p className="mt-3 text-sm font-medium text-emerald-200">{copyMessage}</p>
                      )}
                    </motion.div>
                  </ElectricBorder>
                ) : selectedTrack === 'track3' ? (
                  <ElectricBorder color="#3b82f6" speed={1} chaos={0.12} borderRadius={32} className="cursor-pointer h-full">
                    <motion.div
                      whileHover={{ y: -5 }}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => handleStart('junior')}
                      className="w-full h-full p-4 md:p-8 group flex flex-col items-center text-center justify-center"
                    >
                      <div className="w-16 h-16 md:w-24 md:h-24 rounded-2xl md:rounded-3xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center mb-3 md:mb-8 group-hover:scale-110 transition-transform shadow-[0_0_30px_rgba(59,130,246,0.2)] shrink-0">
                        <Rocket className="w-8 h-8 md:w-12 md:h-12 text-blue-400" />
                      </div>
                      <h3 className="text-2xl md:text-3xl font-black text-white mb-1 md:mb-3 tracking-wide">开始挑战</h3>
                       <p className="text-blue-100/80 text-sm md:text-lg mb-3 md:mb-6">高中</p>
                    </motion.div>
                  </ElectricBorder>
                ) : (
                  <>
                    <ElectricBorder color="#10b981" speed={1} chaos={0.12} borderRadius={32} className="cursor-pointer h-full">
                      <motion.div
                        whileHover={{ y: -5 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={() => handleStart('primary')}
                        className="w-full h-full p-4 md:p-8 group flex flex-col items-center text-center justify-center"
                      >
                        <div className="w-16 h-16 md:w-24 md:h-24 rounded-2xl md:rounded-3xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center mb-3 md:mb-8 group-hover:scale-110 transition-transform shadow-[0_0_30px_rgba(16,185,129,0.2)] shrink-0">
                          <GraduationCap className="w-8 h-8 md:w-12 md:h-12 text-emerald-400" />
                        </div>
                        <h3 className="text-2xl md:text-3xl font-black text-white mb-1 md:mb-3 tracking-wide">小学组<span className="text-lg md:text-xl font-bold opacity-80">(Primary)</span></h3>
                        <p className="text-emerald-100/80 text-sm md:text-lg mb-3 md:mb-6">适合 3-6 年级</p>
                      </motion.div>
                    </ElectricBorder>

                    <ElectricBorder color="#3b82f6" speed={1} chaos={0.12} borderRadius={32} className="cursor-pointer h-full">
                      <motion.div
                        whileHover={{ y: -5 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={() => handleStart('junior')}
                        className="w-full h-full p-4 md:p-8 group flex flex-col items-center text-center justify-center"
                      >
                        <div className="w-16 h-16 md:w-24 md:h-24 rounded-2xl md:rounded-3xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center mb-3 md:mb-8 group-hover:scale-110 transition-transform shadow-[0_0_30px_rgba(59,130,246,0.2)] shrink-0">
                          <Rocket className="w-8 h-8 md:w-12 md:h-12 text-blue-400" />
                        </div>
                        <h3 className="text-2xl md:text-3xl font-black text-white mb-1 md:mb-3 tracking-wide">初中/高中<span className="text-lg md:text-xl font-bold opacity-80">(Junior/Senior)</span></h3>
                        <p className="text-blue-100/80 text-sm md:text-lg mb-3 md:mb-6">适合 7-12 年级，进阶题库</p>
                      </motion.div>
                    </ElectricBorder>
                  </>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="mt-auto pt-4 pb-4 flex justify-center shrink-0">
        {!showAdmin ? (
          <button
            onClick={() => setShowAdmin(true)}
            className="text-white/50 hover:text-white flex items-center text-sm transition-colors font-medium bg-black/10 px-4 py-2 rounded-full backdrop-blur-md"
          >
            <Settings className="w-4 h-4 mr-2" />
            进入后台管理
          </button>
        ) : (
          <div className="flex items-center space-x-2 bg-slate-900/60 p-2.5 rounded-2xl backdrop-blur-xl border border-white/10 shadow-2xl">
            <input 
              type="password" 
              placeholder="后台密码" 
              value={adminCode}
              onChange={(e) => setAdminCode(e.target.value)}
              className="bg-white/10 px-4 py-2.5 rounded-xl text-sm text-white placeholder:text-white/40 outline-none w-32 md:w-40 focus:bg-white/20 focus:ring-2 focus:ring-blue-400 transition-all border border-white/5"
            />
            <button 
              onClick={handleAdminEnter}
              disabled={adminLoading || !adminCode}
              className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-colors shadow-lg"
            >
              {adminLoading ? '验证中' : '确认'}
            </button>
            <button 
              onClick={() => setShowAdmin(false)}
              className="text-white/60 hover:text-white px-2 text-sm font-medium transition-colors"
            >
              取消
            </button>
          </div>
        )}
      </div>
    </motion.div>
  );
}
