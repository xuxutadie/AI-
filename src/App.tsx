import { useState, useEffect } from 'react';
import { ChevronDown } from 'lucide-react';
import Background from './components/Background';
import Auth from './components/Auth';
import FrameworkPanel from './components/FrameworkPanel';
import Selection from './components/Selection';
import Quiz from './components/Quiz';
import PKQuiz from './components/PKQuiz';
import PKResult from './components/PKResult';
import Result from './components/Result';
import AdminPanel from './components/AdminPanel';
import type { AuthStatus, PKMatchResult, PracticeTrack, Question } from './types';
import { clearAdminPassword, refreshAuthStatus, savePracticeRecord, startPractice } from './services/api';

type Screen = 'auth' | 'selection' | 'quiz' | 'result' | 'pk_result' | 'admin';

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

function WhiteListEventsPanel() {
  return (
    <footer className="mx-auto mt-8 w-full max-w-xl rounded-xl border border-white/20 bg-slate-950/80 px-4 lg:mt-12 lg:max-w-none">
      <details className="group">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-medium text-slate-300 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300">
          2026 AI 相关白名单赛事
          <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 group-open:rotate-180" />
        </summary>
        <ul className="grid gap-x-10 gap-y-3 pb-2 text-sm leading-relaxed text-slate-300 sm:grid-cols-2">
          {whiteListEvents.map(item => (
            <li key={item} className="flex items-baseline gap-2">
              <span className="h-1 w-1 shrink-0 rounded-full bg-sky-300" aria-hidden="true" />
              {item}
            </li>
          ))}
        </ul>
      </details>
    </footer>
  );
}

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<Screen>('auth');
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<'primary' | 'junior' | null>(null);
  const [track, setTrack] = useState<PracticeTrack | null>(null);
  const [pkResult, setPkResult] = useState<PKMatchResult | null>(null);
  const [score, setScore] = useState<number>(0);
  const [defended, setDefended] = useState(false);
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

  const handleStartQuiz = async (group: 'primary' | 'junior', selectedTrack: PracticeTrack) => {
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
  }[], wonDefense = false) => {
    setDefended(wonDefense);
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

  const handleFinishPK = (result: PKMatchResult) => {
    setPkResult(result);
    setCurrentScreen('pk_result');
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

      {currentScreen === 'auth' ? (
        <main className="relative z-10 h-full w-full overflow-x-hidden overflow-y-auto custom-scrollbar">
          <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col px-5 py-6 sm:px-8 sm:py-8 lg:px-10">
            <div className="mx-auto grid w-full max-w-xl flex-1 content-start gap-4 lg:max-w-none lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:content-center lg:items-center lg:gap-12 xl:gap-16">
              <div className="min-w-0">
                <header className="mb-4 lg:mb-7">
                  <h1 className="text-[1.8rem] font-bold leading-[1.16] tracking-tight text-white drop-shadow-[0_2px_6px_rgba(2,6,23,0.75)] sm:text-4xl sm:leading-[1.2] lg:text-[2.75rem] xl:text-[3.15rem]">
                    <span className="block">青少年人工智能</span>
                    <span className="block">核心素养练习系统</span>
                  </h1>
                </header>
                <FrameworkPanel />
              </div>
              <Auth onAuthSuccess={handleAuthSuccess} />
            </div>
            <WhiteListEventsPanel />
          </div>
        </main>
      ) : (
        <div className={'relative z-10 flex h-full max-h-[900px] w-full min-w-0 flex-col p-4 transition-all duration-500 md:p-8 ' + (currentScreen === 'selection' ? 'max-w-6xl overflow-x-hidden overflow-y-auto selection-scroll' : currentScreen === 'quiz' && track === 'pk' ? 'max-w-7xl' : 'max-w-4xl')}>
          {currentScreen === 'selection' && (
            <Selection
              authStatus={authStatus!}
              onStart={handleStartQuiz}
              onLogout={handleLogout}
              onAdmin={() => setCurrentScreen('admin')}
            />
          )}
          {currentScreen === 'quiz' && selectedGroup && track && (
            track === 'pk' ? (
              <PKQuiz
                group={selectedGroup}
                onFinish={handleFinishPK}
                onExit={() => setCurrentScreen('selection')}
              />
            ) : (
              <Quiz
                group={selectedGroup}
                track={track}
                onFinish={handleFinishQuiz}
                onExit={() => setCurrentScreen('selection')}
              />
            )
          )}
          {currentScreen === 'pk_result' && pkResult && (
            <PKResult result={pkResult} onBack={() => setCurrentScreen('selection')} />
          )}
          {currentScreen === 'result' && <Result score={score} total={totalQuestions} defended={defended} questionResults={questionResults} onRetry={() => setCurrentScreen('selection')} />}
          {currentScreen === 'admin' && <AdminPanel onExit={() => setCurrentScreen('selection')} />}
        </div>
      )}
    </div>
  );
}
