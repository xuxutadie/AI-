import { useState, useEffect } from 'react';
import Background from './components/Background';
import Auth from './components/Auth';
import Selection from './components/Selection';
import Quiz from './components/Quiz';
import Result from './components/Result';
import AdminPanel from './components/AdminPanel';
import { AuthStatus, Question } from './types';
import { clearAdminPassword, refreshAuthStatus, savePracticeRecord, startPractice } from './services/api';

type Screen = 'auth' | 'selection' | 'quiz' | 'result' | 'admin';

const whiteListEvents = [
  '全国青少年人工智能大赛',
  '全国青少年心理成长知识与应用创新大赛',
  '全球发明大会(中国)竞赛活动官网',
  '全国青少年人工智能辅助生成数字艺术创作者大赛',
  '全国青少年红色文化传承与实践创新大赛',
  '全国青少年人工智能创新挑战赛',
  '中国宋庆龄基金会少年儿童发明奖',
  '全国青少年劳动技能与智能设计大赛',
  '全国青少年安全与应急科普创新大赛',
  '全国青少年信息素养大赛'
];

function WhiteListEventsPanel({ className = '' }: { className?: string }) {
  return (
    <div className={`bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl p-4 md:p-5 shadow-2xl w-full ${className}`}>
      <h3 className="text-white font-bold text-base md:text-lg mb-4 flex items-center justify-center gap-2 border-b border-white/10 pb-3">
        <span className="w-1.5 h-4 bg-blue-400 rounded-full"></span>
        2026 AI 相关白名单赛事
      </h3>
      <div className="flex flex-col gap-2.5 max-h-[60vh] overflow-y-auto pr-2 custom-scrollbar">
        {whiteListEvents.map((item, index) => (
          <button
            key={index}
            className="text-center w-full text-sm text-blue-100/80 hover:text-white bg-white/5 hover:bg-white/10 border border-transparent hover:border-white/20 rounded-xl px-4 py-3 transition-all duration-300 group relative overflow-hidden"
          >
            <span className="relative z-10 line-clamp-2 leading-snug">{item}</span>
            <div className="absolute inset-0 bg-gradient-to-r from-blue-500/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
          </button>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<Screen>('auth');
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<'primary' | 'junior' | null>(null);
  const [track, setTrack] = useState<'track1' | 'track2' | 'track3' | null>(null);
  const [score, setScore] = useState<number>(0);
  const [totalQuestions, setTotalQuestions] = useState<number>(0);
  const [questionResults, setQuestionResults] = useState<{
    question: Question;
    userAnswer: string[];
    earnedPoints: number;
    maxPoints: number;
    isCorrect: boolean;
  }[]>([]);

  useEffect(() => {
    const saved = localStorage.getItem('ai_quiz_auth');
    if (saved) {
      const parsed = JSON.parse(saved) as AuthStatus;
      setAuthStatus(parsed);
      setCurrentScreen('selection');

      if (parsed.userId && parsed.licenseCodeId) {
        refreshAuthStatus({
          userId: parsed.userId,
          licenseCodeId: parsed.licenseCodeId
        }).then(data => {
          setAuthStatus(data.authStatus);
          localStorage.setItem('ai_quiz_auth', JSON.stringify(data.authStatus));
        }).catch(error => {
          console.warn('授权状态刷新失败', error);
        });
      }
    }
  }, []);

  const handleAuthSuccess = (status: AuthStatus) => {
    setAuthStatus(status);
    localStorage.setItem('ai_quiz_auth', JSON.stringify(status));
    
    if (status.type === 'ADMIN') {
      setCurrentScreen('admin');
      return;
    }
    
    setCurrentScreen('selection');
  };

  const handleStartQuiz = async (group: 'primary' | 'junior', selectedTrack: 'track1' | 'track2' | 'track3') => {
    if (authStatus?.remaining !== undefined && authStatus.remaining <= 0) {
      alert('您的能量已耗尽，请重新激活！');
      setCurrentScreen('auth');
      return;
    }

    if (authStatus?.type !== 'ADMIN') {
      if (!authStatus?.userId || !authStatus?.licenseCodeId) {
        alert('授权信息不完整，请重新注册并激活。');
        setCurrentScreen('auth');
        return;
      }

      try {
        const data = await startPractice({
          userId: authStatus.userId,
          licenseCodeId: authStatus.licenseCodeId,
          track: selectedTrack
        });
        setAuthStatus(data.authStatus);
        localStorage.setItem('ai_quiz_auth', JSON.stringify(data.authStatus));
      } catch (error) {
        alert(error instanceof Error ? error.message : '启动练习失败，请稍后重试');
        return;
      }
    }

    setSelectedGroup(group);
    setTrack(selectedTrack);
    setCurrentScreen('quiz');
  };

  const handleFinishQuiz = (finalScore: number, total: number, results?: {
    question: Question;
    userAnswer: string[];
    earnedPoints: number;
    maxPoints: number;
    isCorrect: boolean;
  }[]) => {
    setScore(finalScore);
    setTotalQuestions(total);
    if (results) {
      setQuestionResults(results);
    }
    if (authStatus?.userId && selectedGroup && track) {
      savePracticeRecord({
        userId: authStatus.userId,
        licenseCodeId: authStatus.licenseCodeId,
        track,
        group: selectedGroup,
        score: finalScore,
        totalScore: total,
        questionCount: results?.length || total,
        resultSummary: results?.slice(0, 80).map(item => ({
          questionId: item.question.id,
          type: item.question.type,
          earnedPoints: item.earnedPoints,
          maxPoints: item.maxPoints,
          isCorrect: item.isCorrect
        }))
      }).catch(error => {
        console.warn('练习记录保存失败', error);
      });
    }
    setCurrentScreen('result');
  };

  const handleLogout = () => {
    localStorage.removeItem('ai_quiz_auth');
    clearAdminPassword();
    setAuthStatus(null);
    setCurrentScreen('auth');
  };

  return (
    <div className="relative w-full h-screen overflow-hidden flex items-center justify-center">
      <Background />

      {/* 右侧赛事列表 (仅在授权页显示) */}
      {currentScreen === 'auth' && (
        <div className="hidden md:flex absolute right-4 lg:right-12 top-24 bottom-12 z-10 w-[280px] md:w-[350px] lg:w-[420px] xl:w-[480px] flex-col gap-3 animate-fadeIn [animation-delay:300ms] [animation-fill-mode:both] items-center justify-center">
          <WhiteListEventsPanel />
        </div>
      )}

      <div className={`relative z-10 w-full min-w-0 ${currentScreen === 'selection' ? 'max-w-6xl overflow-x-hidden overflow-y-auto md:overflow-hidden' : 'max-w-4xl'} h-full max-h-[900px] flex flex-col p-4 md:p-8 transition-all duration-500 ${currentScreen === 'auth' ? 'overflow-x-hidden overflow-y-auto md:overflow-visible custom-scrollbar' : ''}`}>
        {currentScreen === 'auth' && <Auth onAuthSuccess={handleAuthSuccess} />}
        {currentScreen === 'auth' && (
          <div className="md:hidden w-full max-w-[500px] mx-auto mt-6 mb-4 shrink-0">
            <WhiteListEventsPanel />
          </div>
        )}
        {currentScreen === 'selection' && (
          <Selection 
            authStatus={authStatus!} 
            onStart={handleStartQuiz} 
            onLogout={handleLogout}
            onAdmin={() => setCurrentScreen('admin')}
          />
        )}
        {currentScreen === 'quiz' && selectedGroup && track && (
          <Quiz 
            group={selectedGroup} 
            track={track as 'track1' | 'track2' | 'track3'}
            onFinish={handleFinishQuiz} 
            onExit={() => setCurrentScreen('selection')} 
          />
        )}
        {currentScreen === 'result' && <Result score={score} total={totalQuestions} questionResults={questionResults} onRetry={() => setCurrentScreen('selection')} />}
        {currentScreen === 'admin' && <AdminPanel onExit={() => setCurrentScreen('selection')} />}
      </div>
    </div>
  );
}
