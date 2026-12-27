import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Clock, CheckCircle2, XCircle } from 'lucide-react';
import { Question } from '../types';
import questionsData from '../data/questions.json';
import { calculateFillInBlanksScore } from '../services/fillInScoring';
import { calculateShortAnswerScore } from '../services/shortAnswerScoring';
import { Battlefield, GameQuestion, PracticeModeSwitch } from './DefenseGame';
import { useDefenseAudio } from './useDefenseAudio';
import { answerDefense, checkArrival, nearestZombie, pauseDefense, readingBonus, resumeDefense, startDefense, timeNextQuestion, type DefenseRound } from './defenseRound';

// 动画配置
const SLIDE_DURATION = 0.4; // 滑动动画时长
const FEEDBACK_DURATION = 500; // 默认反馈显示时长(ms)

function questionBonus(question: Question, subIndex: number) {
  if (question.type === 'comprehensive' && question.subQuestions) {
    return readingBonus(question.subQuestions[subIndex].question, question.scenario);
  }
  return readingBonus(question.question);
}

export default function Quiz({ 
  group, 
  track,
  onFinish, 
  onExit 
}: { 
  group: 'primary' | 'junior';
  track: 'track1' | 'track2' | 'track3';
  onFinish: (score: number, total: number, results?: { question: Question; userAnswer: string[]; earnedPoints: number; maxPoints: number; isCorrect: boolean }[], defended?: boolean) => void;
  onExit: () => void;
}) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [currentSubIndex, setCurrentSubIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<string[]>([]);
  const [timeLeft, setTimeLeft] = useState(3600); // 60 minutes
  const [feedback, setFeedback] = useState<'correct' | 'wrong' | 'partial' | null>(null);
  
  // 简答题评分结果
  const [shortAnswerScore, setShortAnswerScore] = useState<number | null>(null);
  
  const questionResultsRef = useRef<{
    question: Question;
    userAnswer: string[];
    earnedPoints: number;
    maxPoints: number;
    isCorrect: boolean;
  }[]>([]);
  const pendingNext = useRef<number>();
  const examDeadline = useRef(0);
  const submittedKey = useRef('');
  const finished = useRef(false);
  const [round, setRound] = useState<DefenseRound | null>(null);
  const { audio, controls } = useDefenseAudio();
  const roundRef = useRef<DefenseRound | null>(null);
  const inGame = !!round && round.phase !== 'paused';
  const gameLayout = useRef<HTMLElement>(null);
  const key = currentIndex + ':' + currentSubIndex;
  const currentKey = useRef(key);
  currentKey.current = key;

  const publishRound = useCallback((next: DefenseRound | null, event?: 'answer') => {
    // 仅调整下一题的计时，不应再触发一次答题音效。
    if (event === 'answer' || roundRef.current?.phase !== next?.phase) audio.update(roundRef.current, next);
    roundRef.current = next;
    setRound(next);
  }, [audio]);

  const switchMode = (game: boolean) => {
    const active = roundRef.current;
    const now = performance.now();
    if (game) publishRound(active ? resumeDefense(active, now) : startDefense(now, bonus));
    else if (active) publishRound(active.phase === 'lost' ? null : pauseDefense(active, now));
  };

  useEffect(() => {
    if (!round || round.phase !== 'active') return;
    // 到达时间由绝对时刻决定，标签页降频后也不能补交过期的答案。
    const deadline = nearestZombie(round).arrivesAt;
    const timer = window.setTimeout(() => {
      if (roundRef.current === round) publishRound(checkArrival(round, Math.max(performance.now(), deadline)));
    }, Math.ceil(Math.max(0, deadline - performance.now())));
    return () => window.clearTimeout(timer);
  }, [round, publishRound]);

  useEffect(() => () => window.clearTimeout(pendingNext.current), []);

  useEffect(() => {
    const viewport = window.visualViewport;
    const layout = gameLayout.current;
    if (!inGame || !viewport || !layout) return;
    // 键盘弹出时让输入区跟随可见视口，避免确认按钮被遮挡。
    const resize = () => {
      const keyboardOpen = viewport.scale === 1 && window.innerHeight - viewport.height > 100;
      layout.style.height = keyboardOpen ? viewport.height + 'px' : '';
      layout.style.top = keyboardOpen ? viewport.offsetTop + 'px' : '';
    };
    resize();
    viewport.addEventListener('resize', resize);
    viewport.addEventListener('scroll', resize);
    return () => {
      viewport.removeEventListener('resize', resize);
      viewport.removeEventListener('scroll', resize);
    };
  }, [inGame]);
  
  // 加载状态
  const [isLoading, setIsLoading] = useState(true);

  // 随机打乱选项顺序的函数
  const shuffleOptions = (questions: Question[]): Question[] => {
    return questions.map(q => {
      // 只对单选题和多选题打乱选项
      if ((q.type === 'single' || q.type === 'multiple') && q.options) {
        // 深拷贝题目，避免修改原始数据
        const questionCopy = JSON.parse(JSON.stringify(q));
        
        // 创建选项数组并记录原始key
        const optionEntries = Object.entries(questionCopy.options);
        // 随机打乱
        const shuffled = [...optionEntries].sort(() => Math.random() - 0.5);
        
        // 创建新的选项对象
        const newOptions: Record<string, string> = {};
        const keyMapping: Record<string, string> = {}; // 旧key -> 新key
        
        shuffled.forEach(([oldKey, value], index) => {
          const newKey = String.fromCharCode(65 + index); // A, B, C, D...
          newOptions[newKey] = value as string;
          keyMapping[oldKey as string] = newKey;
        });
        
        // 更新答案映射
        let newAnswer: string | string[];
        if (questionCopy.type === 'single') {
          newAnswer = keyMapping[questionCopy.answer as string];
        } else {
          // 多选题
          newAnswer = (questionCopy.answer as string[]).map(oldKey => keyMapping[oldKey]);
        }
        
        return {
          ...questionCopy,
          options: newOptions,
          answer: newAnswer
        };
      }
      // 对于非选择题，直接深拷贝返回
      return JSON.parse(JSON.stringify(q));
    });
  };

  useEffect(() => {
    let filtered = (questionsData as Question[]);

    // 获取并过滤掉最近使用过的题目ID
    const historyKey = `quiz_history_${track}_${group}`;
    const usedIdsRaw = localStorage.getItem(historyKey);
    const usedIds: string[] = usedIdsRaw ? JSON.parse(usedIdsRaw) : [];

    if (track === 'track1') {
      // 小学入口：合并原赛道一小学组和原小学组题库
      filtered = filtered.filter(q => 
        (group === 'primary' && (q.group === 'track1_primary' || q.group === 'primary')) ||
        (group === 'junior' && (q.group === 'track1_junior' || q.group === 'junior'))
      );
    } else if (track === 'track3') {
      // 高中入口：使用高中题库，当前数据集中主要为 track3_junior
      filtered = filtered.filter(q => 
        (group === 'primary' && q.group === 'track3_primary') ||
        (group === 'junior' && q.group === 'track3_junior')
      );
    } else {
      // 初中入口：合并原赛道一初中组和原初中组题库
      filtered = filtered.filter(q =>
        (group === 'primary' && (q.group === 'track1_primary' || q.group === 'primary')) ||
        (group === 'junior' && (q.group === 'track1_junior' || q.group === 'junior'))
      );
    }

    // 初中练习需要回顾部分小学衔接知识点：单独保留小学池，仅初中入口启用。
    const enablePrimaryReview = track === 'track2' && group === 'junior';
    const primaryReviewPool = enablePrimaryReview
      ? (questionsData as Question[]).filter(q => q.group === 'track1_primary' || q.group === 'primary')
      : [];

    // 辅助函数：从数组中随机选择指定数量的不重复题目（基于题目正文去重），并优先避开历史题目
    const selectRandomQuestions = (pool: Question[], count: number): Question[] => {
      // 1. 先根据题目文本进行初步去重，确保同一次测试不会出现文本完全相同的题
      const uniquePoolByText: Question[] = [];
      const seenTexts = new Set<string>();
      
      for (const q of pool) {
        const cleanText = q.question.trim();
        if (!seenTexts.has(cleanText)) {
          seenTexts.add(cleanText);
          uniquePoolByText.push(q);
        }
      }

      // 2. 尝试从不在历史记录中的题目中选
      const freshPool = uniquePoolByText.filter(q => !usedIds.includes(q.id));
      
      let selected: Question[] = [];
      if (freshPool.length >= count) {
        // 如果新题足够，直接从新题中随机选
        const shuffled = [...freshPool].sort(() => Math.random() - 0.5);
        selected = shuffled.slice(0, count);
      } else {
        // 如果新题不够，先拿走所有新题，剩下的从旧题（历史记录）中选
        selected = [...freshPool];
        const remainingCount = count - freshPool.length;
        const usedPool = uniquePoolByText.filter(q => usedIds.includes(q.id));
        const shuffledUsed = [...usedPool].sort(() => Math.random() - 0.5);
        selected = [...selected, ...shuffledUsed.slice(0, Math.min(remainingCount, shuffledUsed.length))];
      }
      return selected;
    };

    // 初中卷小学衔接题占比：每类客观题约 20%（10 题中约 2 题），简答题量少暂不强制混入。
    const PRIMARY_REVIEW_RATIO = 0.2;

    // 与 selectRandomQuestions 相同的排序口径：题干去重后，优先未在近期历史中出现的题。
    const orderCandidates = (pool: Question[]): Question[] => {
      const uniqueByText: Question[] = [];
      const seenTexts = new Set<string>();
      for (const q of pool) {
        const cleanText = q.question.trim();
        if (!seenTexts.has(cleanText)) {
          seenTexts.add(cleanText);
          uniqueByText.push(q);
        }
      }
      const freshPool = uniqueByText.filter(q => !usedIds.includes(q.id));
      const usedPool = uniqueByText.filter(q => usedIds.includes(q.id));
      return [
        ...[...freshPool].sort(() => Math.random() - 0.5),
        ...[...usedPool].sort(() => Math.random() - 0.5),
      ];
    };

    // 初中分层抽题：先按比例取小学衔接题，再取初中题；跨池按 id/题干去重，题量不足时自动互补。
    const selectJuniorWithReview = (
      juniorPool: Question[],
      primaryPool: Question[],
      count: number,
    ): Question[] => {
      const juniorOrder = orderCandidates(juniorPool);
      const primaryOrder = orderCandidates(primaryPool);
      const reviewTarget = Math.min(primaryOrder.length, Math.round(count * PRIMARY_REVIEW_RATIO));
      const mainTarget = count - reviewTarget;

      const chosen: Question[] = [];
      const chosenIds = new Set<string>();
      const chosenTexts = new Set<string>();
      const pushUnique = (q: Question): boolean => {
        const cleanText = q.question.trim().replace(/\s+/g, '');
        if (chosenIds.has(q.id) || chosenTexts.has(cleanText)) return false;
        chosenIds.add(q.id);
        chosenTexts.add(cleanText);
        chosen.push(q);
        return true;
      };

      let reviewPicked = 0;
      for (const q of primaryOrder) {
        if (reviewPicked >= reviewTarget) break;
        if (pushUnique(q)) reviewPicked += 1;
      }

      let mainPicked = 0;
      for (const q of juniorOrder) {
        if (mainPicked >= mainTarget) break;
        if (pushUnique(q)) mainPicked += 1;
      }

      // 若某一池因去重或题量不足没取够，用另一池的剩余题目补足，保证总题量稳定。
      if (chosen.length < count) {
        for (const q of juniorOrder) {
          if (chosen.length >= count) break;
          pushUnique(q);
        }
      }
      if (chosen.length < count) {
        for (const q of primaryOrder) {
          if (chosen.length >= count) break;
          pushUnique(q);
        }
      }

      return chosen.slice(0, count);
    };

    // 仅初中入口启用小学衔接分层；其他学段沿用原随机抽题。
    const pickByType = (mainPool: Question[], reviewPool: Question[], count: number): Question[] =>
      enablePrimaryReview
        ? selectJuniorWithReview(mainPool, reviewPool, count)
        : selectRandomQuestions(mainPool, count);

    // 辅助函数：根据题目ID或内容去重
    const removeDuplicates = (questions: Question[]): Question[] => {
      const seenIds = new Set<string>();
      const seenTexts = new Set<string>();
      return questions.filter(q => {
        const cleanText = q.question.trim().replace(/\s+/g, '');
        if (seenIds.has(q.id) || seenTexts.has(cleanText)) {
          return false;
        }
        seenIds.add(q.id);
        seenTexts.add(cleanText);
        return true;
      });
    };

    let selectedQuestions: Question[] = [];

    if (track === 'track3') {
      // 赛道3：单选25% 多选25% 填空50%
      // 设总共20道题：5单选(5分) + 5多选(5分) + 10填空(5分) = 100分
      const singlePool = filtered.filter(q => q.type === 'single');
      const multiPool = filtered.filter(q => q.type === 'multiple');
      const fillPool = filtered.filter(q => q.type === 'fill_in_the_blanks');

      const singleQs = selectRandomQuestions(singlePool, 5);
      const multiQs = selectRandomQuestions(multiPool, 5);
      const fillQs = selectRandomQuestions(fillPool, 10);

      [...singleQs, ...multiQs, ...fillQs].forEach(q => q.points = 5);

      selectedQuestions = removeDuplicates([...singleQs, ...multiQs, ...fillQs]);
    } else {
      // 小学、初中：合并题库后统一为 10单选、10多选、10判断、10填空、2简答
      const singlePool = filtered.filter(q => q.type === 'single');
      const multiPool = filtered.filter(q => q.type === 'multiple');
      const boolPool = filtered.filter(q => q.type === 'boolean');
      const fillPool = filtered.filter(q => q.type === 'fill_in_the_blanks');
      // 旧题库中有些简答题缺少参考答案，无法评分，也无法正确触发游戏奖励。
      const shortPool = filtered.filter(q => q.type === 'short_answer' && String(q.answer ?? '').trim().length > 0);

      // 小学衔接题按相同题型分别准备。
      const primarySinglePool = primaryReviewPool.filter(q => q.type === 'single');
      const primaryMultiPool = primaryReviewPool.filter(q => q.type === 'multiple');
      const primaryBoolPool = primaryReviewPool.filter(q => q.type === 'boolean');
      const primaryFillPool = primaryReviewPool.filter(q => q.type === 'fill_in_the_blanks');
      const primaryShortPool = primaryReviewPool.filter(
        q => q.type === 'short_answer' && String(q.answer ?? '').trim().length > 0,
      );

      const singleQs = pickByType(singlePool, primarySinglePool, 10);
      const multiQs = pickByType(multiPool, primaryMultiPool, 10);
      const boolQs = pickByType(boolPool, primaryBoolPool, 10);
      const fillQs = pickByType(fillPool, primaryFillPool, 10);
      const shortQs = pickByType(shortPool, primaryShortPool, 2);

      [...singleQs, ...multiQs, ...boolQs, ...fillQs].forEach(q => q.points = 2);
      shortQs.forEach(q => q.points = 10);

      selectedQuestions = removeDuplicates([...singleQs, ...multiQs, ...boolQs, ...fillQs, ...shortQs]);
    }

    if (selectedQuestions.length === 0) {
      selectedQuestions = (questionsData as Question[]).slice(0, 10);
    }

    // 随机打乱选项顺序
    selectedQuestions = shuffleOptions(selectedQuestions);

    // 更新历史记录：保存当前选中的题目ID，并限制历史长度（防止以后没题出）
    // 策略：保留最近 3 次测试的题目量（大约 60 道）
    const currentIds = selectedQuestions.map(q => q.id);
    const updatedUsedIds = [...currentIds, ...usedIds].slice(0, 100); 
    localStorage.setItem(historyKey, JSON.stringify(updatedUsedIds));

    setQuestions(selectedQuestions);
    setIsLoading(false);
  }, [group, track]);

  const finishQuiz = useCallback((defended = false) => {
    if (finished.current || !questions.length) return;
    finished.current = true;
    window.clearTimeout(pendingNext.current);
    const results = questionResultsRef.current;
    const score = Math.round(results.reduce((sum, result) => sum + result.earnedPoints, 0) * 2) / 2;
    const total = questions.reduce((sum, question) => sum + (question.type === 'comprehensive' && question.subQuestions
      ? question.subQuestions.reduce((points, sub) => points + sub.points, 0) : question.points), 0);
    onFinish(score, total, results, defended);
  }, [questions, onFinish]);

  useEffect(() => {
    if (!questions.length) return;
    if (!examDeadline.current) examDeadline.current = Date.now() + 3600_000;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((examDeadline.current - Date.now()) / 1000));
      setTimeLeft(remaining);
      if (remaining === 0) finishQuiz(roundRef.current?.phase === 'won');
    }, 1000);
    return () => window.clearInterval(timer);
  }, [questions, finishQuiz]);

  const isLast = currentIndex === questions.length - 1;
  const currentQ = questions[currentIndex];
  const bonus = currentQ ? questionBonus(currentQ, currentSubIndex) : 0;
  
  // 获取当前实际渲染的题目（如果是综合题则获取当前子题目）
  const q = currentQ?.type === 'comprehensive' && currentQ.subQuestions 
    ? currentQ.subQuestions[currentSubIndex] 
    : currentQ;

  const handleOptionClick = (optionKey: string) => {
    if (submittedKey.current === key || currentKey.current !== key || finished.current) return;
    if (inGame) audio.select();
    // 直接从 questions 和 currentIndex 获取当前题目，避免闭包问题
    const q = questions[currentIndex];
    
    // 如果是综合大题，需要获取当前子题目
    const currentQuestion = q.type === 'comprehensive' && q.subQuestions 
      ? q.subQuestions[currentSubIndex] 
      : q;

    if (currentQuestion.type === 'single' || currentQuestion.type === 'boolean') {
      setSelectedAnswers([optionKey]);
    } else if (currentQuestion.type === 'multiple') {
      setSelectedAnswers(prev => 
        prev.includes(optionKey) 
          ? prev.filter(k => k !== optionKey)
          : [...prev, optionKey]
      );
    }
  };

  const handleConfirm = () => {
    if (submittedKey.current === key || currentKey.current !== key || finished.current) return;
    // 获取当前实际题目（如果是综合题则获取当前子题目）
    const q = currentQ.type === 'comprehensive' && currentQ.subQuestions 
      ? currentQ.subQuestions[currentSubIndex] 
      : currentQ;

    if (selectedAnswers.length === 0 && q.type !== 'short_answer' && q.type !== 'fill_in_the_blanks') return;

    let isCorrect = false;
    let earnedPoints = 0;
    
    if (q.type === 'single') {
      isCorrect = selectedAnswers[0] === q.answer;
      earnedPoints = isCorrect ? q.points : 0;
    } else if (q.type === 'boolean') {
      const isUserTrue = selectedAnswers[0] === '正确' || selectedAnswers[0] === 'True' || selectedAnswers[0] === '√' || selectedAnswers[0] === '对';
      
      const answerStr = String(q.answer).trim();
      const isAnswerTrue = answerStr === 'True' || answerStr === '正确' || answerStr === '√' || answerStr === '对';
      const isAnswerFalse = answerStr === 'False' || answerStr === '错误' || answerStr === '×' || answerStr === '错';
      
      if (isAnswerTrue) {
        isCorrect = isUserTrue;
      } else if (isAnswerFalse) {
        isCorrect = !isUserTrue;
      } else {
        isCorrect = false;
      }
      earnedPoints = isCorrect ? q.points : 0;
    } else if (q.type === 'multiple') {
      const correctAnswers = q.answer as string[];
      isCorrect = 
        selectedAnswers.length === correctAnswers.length && 
        selectedAnswers.every(a => correctAnswers.includes(a));
      earnedPoints = isCorrect ? q.points : 0;
    }

    if (q.type === 'fill_in_the_blanks') {
      earnedPoints = calculateFillInBlanksScore(q, selectedAnswers[0] || '');
      isCorrect = earnedPoints >= q.points;
    } else if (q.type === 'short_answer') {
      earnedPoints = calculateShortAnswerScore(selectedAnswers[0] || '', String(q.answer), q.points);
      isCorrect = earnedPoints >= q.points * 0.6;
    }

    const hasNextSub = currentQ.type === 'comprehensive' && !!currentQ.subQuestions
      && currentSubIndex < currentQ.subQuestions.length - 1;
    const lastAnswer = isLast && !hasNextSub;
    const battle = roundRef.current;
    if (battle && battle.phase !== 'paused') {
      const next = answerDefense(battle, isCorrect, performance.now(), lastAnswer);
      publishRound(next, 'answer');
      if (next.phase === 'lost' || battle.phase !== 'active') return;
    }

    // 一个已确认的答案只记一次分，也只允许发射一次炮弹。
    submittedKey.current = key;
    const written = q.type === 'fill_in_the_blanks' || q.type === 'short_answer';
    questionResultsRef.current.push({
      question: written || currentQ.type === 'comprehensive'
        ? { ...q, id: currentQ.id + '_' + q.id } as Question : currentQ,
      userAnswer: [...selectedAnswers], earnedPoints, maxPoints: q.points, isCorrect,
    });
    if (q.type === 'short_answer') setShortAnswerScore(earnedPoints);
    setFeedback(isCorrect ? 'correct' : q.type === 'short_answer' && earnedPoints >= q.points * 0.3 ? 'partial' : 'wrong');

    const delay = q.type === 'fill_in_the_blanks' && !isCorrect ? 1000 : FEEDBACK_DURATION;
    pendingNext.current = window.setTimeout(() => {
      if (lastAnswer) {
        finishQuiz(roundRef.current?.phase === 'won');
        return;
      }
      const nextIndex = hasNextSub ? currentIndex : currentIndex + 1;
      const nextSubIndex = hasNextSub ? currentSubIndex + 1 : 0;
      if (roundRef.current) {
        const nextBonus = questionBonus(questions[nextIndex], nextSubIndex);
        publishRound(timeNextQuestion(roundRef.current, performance.now(), nextBonus));
      }
      setSelectedAnswers([]);
      setFeedback(null);
      setShortAnswerScore(null);
      setCurrentSubIndex(nextSubIndex);
      setCurrentIndex(nextIndex);
    }, delay + (inGame || hasNextSub ? 0 : SLIDE_DURATION * 1000));
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const getTypeLabel = (type: string) => {
    if (type === 'short_answer') {
      return '简答题';
    }
    const map: Record<string, string> = {
      single: '单选题',
      multiple: '多选题',
      boolean: '判断题',
      fill_in_the_blanks: '填空题',
      comprehensive: '综合大题'
    };
    return map[type] || '未知题型';
  };

  const getTypeScoreInfo = (type: string) => {
    // 根据当前赛道和题型计算分数
    if (track === 'track3') {
      // 高中：5单选 + 5多选 + 10填空，每题5分，共100分
      const seniorCountMap: Record<string, number> = {
        single: 5,
        multiple: 5,
        fill_in_the_blanks: 10,
      };
      const perQuestion = 5;
      const count = seniorCountMap[type] ?? 0;
      return { perQuestion, count, total: perQuestion * count };
    } else {
      // 小学、初中：10单选(2分) + 10多选(2分) + 10判断(2分) + 10填空(2分) + 2简答(10分) = 100分
      const scoreMap: Record<string, number> = {
        single: 2,
        multiple: 2,
        boolean: 2,
        short_answer: 10,
        fill_in_the_blanks: 2
      };
      const countMap: Record<string, number> = {
        single: 10,
        multiple: 10,
        boolean: 10,
        short_answer: 2,
        fill_in_the_blanks: 10
      };
      const perQuestion = scoreMap[type] || 2;
      const count = countMap[type] || 1;
      const total = perQuestion * count;
      return { perQuestion, count, total };
    }
  };

  // 加载状态显示
  if (isLoading || questions.length === 0) {
    return (
      <div className="w-full h-full flex items-center justify-center">
        <div className="text-white text-xl flex flex-col items-center">
          <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4"></div>
          正在生成专属试卷...
        </div>
      </div>
    );
  }

  const modeSwitch = <PracticeModeSwitch game={inGame} onChange={switchMode} disabled={feedback !== null} />;
  if (inGame && round) {
    return <main ref={gameLayout} className="def-layout">
      <Battlefield round={round} modes={modeSwitch} audioControls={controls} onRestart={() => publishRound(startDefense(performance.now(), bonus))}
        onReturn={() => switchMode(false)} />
      <GameQuestion question={q} bonus={bonus} scenario={currentQ.type === 'comprehensive' ? currentQ.scenario : undefined}
        number={currentQ.type === 'comprehensive' ? (currentIndex + 1) + ' · ' + (currentSubIndex + 1) : String(currentIndex + 1)}
        typeLabel={getTypeLabel(q.type)} selected={selectedAnswers} feedback={feedback}
        locked={feedback !== null || round.phase !== 'active'} shortScore={shortAnswerScore}
        onChoose={handleOptionClick} onText={text => setSelectedAnswers([text])} onConfirm={handleConfirm} onExit={onExit} />
    </main>;
  }

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      className="w-full h-full flex flex-col"
    >
      <div className="mb-2 flex shrink-0">{modeSwitch}</div>
      {/* Header Info */}
      <div className="glass-panel bg-white/10 border border-white/20 rounded-2xl p-4 flex justify-between items-center mb-6">
        <div className="flex items-center space-x-4">
          <div className="text-white font-bold text-lg tracking-wider">
            {currentIndex + 1} <span className="text-white/50 text-sm">/ {questions.length}</span>
          </div>
          <div className="h-6 w-px bg-white/20"></div>
          <div className="text-blue-200 font-medium flex items-center">
            <span className="text-lg font-bold text-yellow-300 drop-shadow-[0_0_8px_rgba(253,224,71,0.8)]">{getTypeLabel(currentQ.type)}</span><span className="ml-3 text-xs bg-gradient-to-r from-yellow-500/20 to-amber-500/20 px-3 py-1.5 rounded-full text-yellow-200 font-medium border border-yellow-500/30 shadow-[0_0_10px_rgba(234,179,8,0.3)]">{(() => {const scoreInfo = getTypeScoreInfo(currentQ.type);return `${scoreInfo.count}道，每题${scoreInfo.perQuestion}分，共${scoreInfo.total}分`;})()}</span>
          </div>
        </div>
        
        <div className="flex items-center space-x-4">
          <div className="text-amber-300 flex items-center font-mono text-lg bg-black/20 px-3 py-1 rounded-lg backdrop-blur-md border border-white/10">
            <Clock className="w-5 h-5 mr-2 text-amber-400" />
            {formatTime(timeLeft)}
          </div>
          <button onClick={onExit} className="text-white/60 hover:text-white text-sm ml-4 transition-colors font-medium">
            退出
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-1.5 bg-white/10 rounded-full mb-8 overflow-hidden shadow-inner border border-white/5">
        <motion.div 
          className="h-full bg-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.8)]"
          initial={{ width: 0 }}
          animate={{ width: `${((currentIndex + 1) / questions.length) * 100}%` }}
        />
      </div>

      {/* Question Card */}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentQ.id}
          initial={{ 
            opacity: 0, 
            x: 100,
            scale: 0.95
          }}
          animate={{ 
            opacity: 1, 
            x: 0,
            scale: 1
          }}
          exit={{ 
            opacity: 0, 
            x: -100,
            scale: 0.95
          }}
          transition={{ 
            duration: SLIDE_DURATION,
            ease: [0.4, 0, 0.2, 1] // 使用缓动函数使动画更自然
          }}
          className="flex-1 flex flex-col min-h-0 glass-card p-4 md:p-8 w-full max-w-6xl mx-auto"
        >
          <div className="flex-1 overflow-y-auto pr-2 pb-2">
            {currentQ.type === 'comprehensive' && currentQ.scenario && (
              <div className="mb-6 p-4 md:p-6 bg-white/5 rounded-2xl border border-white/10 shadow-inner group">
                <div className="flex items-center gap-2 mb-3">
                  <span className="px-2 py-0.5 bg-blue-500/20 text-blue-400 text-xs font-bold rounded-md border border-blue-500/30">情境背景</span>
                  <div className="h-px flex-1 bg-white/10"></div>
                </div>
                <div className="text-gray-200 text-base md:text-lg leading-relaxed whitespace-pre-wrap font-medium">
                  {currentQ.scenario}
                </div>
              </div>
            )}

            <h2 className="text-xl md:text-2xl font-bold text-white mb-6 leading-relaxed drop-shadow-md whitespace-pre-wrap">
              {currentQ.type === 'comprehensive' && currentQ.subQuestions 
                ? `(${currentSubIndex + 1}/${currentQ.subQuestions.length}) ${q.question.replace(/^\d+[.、：:]\s*/, '')}`
                : q.question.replace(/^\d+[.、：:]\s*/, '')}
            </h2>

            <div className="space-y-3">
              {q.type === 'boolean' && (
                <>
                  {['True', 'False'].map(opt => {
                    const isSelected = selectedAnswers.includes(opt);
                    const answerStr = String(q.answer).trim();
                    const isAnswerTrue = answerStr === 'True' || answerStr === '正确' || answerStr === '√' || answerStr === '对';
                    const correctOpt = isAnswerTrue ? 'True' : 'False';
                    const isCorrect = opt === correctOpt;
                    const showResult = feedback !== null;
                    
                    let btnClass = 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20';
                    
                    if (showResult) {
                      if (isCorrect) {
                        btnClass = 'bg-emerald-500/20 border-emerald-400/50 shadow-[0_4px_15px_rgba(16,185,129,0.2)]';
                      } else if (isSelected && !isCorrect) {
                        btnClass = 'bg-red-500/20 border-red-400/50 shadow-[0_4px_15px_rgba(239,68,68,0.2)]';
                      }
                    } else if (isSelected) {
                      btnClass = 'bg-blue-500/20 border-blue-400/50 shadow-[0_4px_15px_rgba(59,130,246,0.2)]';
                    }
                    
                    return (
                      <motion.button
                        key={opt}
                        onClick={() => !showResult && handleOptionClick(opt)}
                        disabled={showResult}
                        initial={false}
                        animate={{
                          scale: isSelected ? 1.02 : 1
                        }}
                        transition={{ duration: 0.2 }}
                        className={`w-full text-left p-4 rounded-xl border-2 transition-all flex items-center justify-between ${btnClass} ${showResult ? 'cursor-default' : 'cursor-pointer'}`}
                      >
                        <span className="text-base md:text-lg font-medium text-white">{opt === 'True' ? '正确' : '错误'}</span>
                        {showResult && isCorrect && (
                          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                        )}
                        {showResult && isSelected && !isCorrect && (
                          <XCircle className="w-5 h-5 text-red-400" />
                        )}
                      </motion.button>
                    );
                  })}
                </>
              )}

              {(q.type === 'single' || q.type === 'multiple') && q.options && (
                Object.entries(q.options).map(([key, val]) => {
                  const isSelected = selectedAnswers.includes(key);
                  const correctAnswers = q.type === 'multiple' 
                    ? (q.answer as string[]) 
                    : [q.answer as string];
                  const isCorrect = correctAnswers.includes(key);
                  const showResult = feedback !== null; // 提交后显示结果
                  
                  // 根据状态确定样式
                  let optionStateClass = 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20';
                  let keyClass = 'bg-white/10 text-white/70';
                  
                  if (showResult) {
                    // 提交后显示正确/错误状态
                    if (isCorrect) {
                      // 正确答案显示绿色
                      optionStateClass = 'bg-emerald-500/20 border-emerald-400/50 shadow-[0_4px_15px_rgba(16,185,129,0.2)]';
                      keyClass = 'bg-emerald-500 text-white';
                    } else if (isSelected && !isCorrect) {
                      // 选错的显示红色
                      optionStateClass = 'bg-red-500/20 border-red-400/50 shadow-[0_4px_15px_rgba(239,68,68,0.2)]';
                      keyClass = 'bg-red-500 text-white';
                    }
                  } else if (isSelected) {
                    // 未提交时，选中状态
                    optionStateClass = 'bg-blue-500/20 border-blue-400/50 shadow-[0_4px_15px_rgba(59,130,246,0.2)]';
                    keyClass = 'bg-blue-500 text-white';
                  }

                  return (
                    <motion.button
                      key={key}
                      onClick={() => !showResult && handleOptionClick(key)}
                      disabled={showResult}
                      initial={false}
                      animate={{
                        scale: isSelected ? 1.02 : 1,
                        backgroundColor: showResult 
                          ? (isCorrect ? 'rgba(16,185,129,0.2)' : (isSelected && !isCorrect ? 'rgba(239,68,68,0.2)' : 'rgba(255,255,255,0.05)'))
                          : (isSelected ? 'rgba(59,130,246,0.2)' : 'rgba(255,255,255,0.05)')
                      }}
                      transition={{ duration: 0.2 }}
                      className={`w-full text-left p-3 md:p-4 rounded-xl border-2 transition-all flex items-center ${optionStateClass} ${showResult ? 'cursor-default' : 'cursor-pointer'}`}
                    >
                      <span className={`w-8 h-8 rounded-lg flex items-center justify-center mr-3 md:mr-4 font-bold shrink-0 transition-colors ${keyClass}`}>
                        {key}
                      </span>
                      <span className="text-base md:text-lg font-medium text-white">{val}</span>
                      {showResult && isCorrect && (
                        <CheckCircle2 className="w-5 h-5 ml-auto text-emerald-400" />
                      )}
                      {showResult && isSelected && !isCorrect && (
                        <XCircle className="w-5 h-5 ml-auto text-red-400" />
                      )}
                    </motion.button>
                  );
                })
              )}
              
              {(q.type === 'short_answer' || q.type === 'fill_in_the_blanks') && (
                <div className="space-y-3">
                  <div className="bg-white/5 rounded-xl p-2 border-2 border-white/10 focus-within:border-blue-400/50 focus-within:bg-white/10 transition-colors shadow-sm">
                    <textarea
                      key={`q_${currentIndex}_${currentSubIndex}`} // 强制重新渲染 textarea
                      value={selectedAnswers[0] || ''}
                      disabled={feedback !== null}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck="false"
                      className="w-full h-24 md:h-32 bg-transparent p-3 md:p-4 text-white outline-none resize-none placeholder:text-white/30"
                      placeholder={q.type === 'fill_in_the_blanks' ? "可填写同义答案，请遵守题目格式要求" : "请输入你的答案..."}
                      onChange={(e) => setSelectedAnswers([e.target.value])}
                    />
                  </div>
                  
                  {/* 本地简答评分 */}
                  {q.type === 'short_answer' && shortAnswerScore !== null && (
                    <div className="bg-blue-500/10 rounded-xl p-4 border border-blue-500/30">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-blue-400 font-bold text-lg">本地评分结果</span>
                        <span className="text-white font-bold text-xl">{shortAnswerScore.toFixed(1)}/{q.points}分</span>
                      </div>
                    </div>
                  )}

                  {/* 同义答案也可得分，题库原文仅作参考 */}
                  {q.type === 'fill_in_the_blanks' && feedback !== null && (
                    <div className="bg-emerald-500/20 rounded-xl p-4 border-2 border-emerald-400/50 shadow-[0_0_20px_rgba(16,185,129,0.2)] animate-fadeIn">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-emerald-400 font-bold text-lg flex items-center gap-2">
                          <CheckCircle2 className="w-5 h-5" />
                          参考答案
                        </span>
                      </div>
                      <p className="text-white text-xl font-bold leading-relaxed bg-black/20 p-3 rounded-lg border border-white/10">
                        {Array.isArray(q.answer) ? q.answer.join(' / ') : q.answer}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Bottom Action Area */}
          <div className="mt-4 pt-4 border-t border-white/10 flex justify-between items-center relative shrink-0">
            <div className="absolute left-1/2 -translate-x-1/2 top-0 mt-4 flex items-center justify-center">
              {feedback === 'correct' && (
                <div className="text-emerald-400 flex items-center bg-emerald-500/20 px-4 py-2 md:px-6 md:py-3 rounded-full font-bold text-base md:text-xl shadow-lg border border-emerald-500/30 backdrop-blur-md">
                  <CheckCircle2 className="w-5 h-5 md:w-6 md:h-6 mr-2" /> 回答正确
                </div>
              )}
              {feedback === 'wrong' && (
                <div className="text-red-400 flex items-center bg-red-500/20 px-4 py-2 md:px-6 md:py-3 rounded-full font-bold text-base md:text-xl shadow-lg border border-red-500/30 backdrop-blur-md">
                  <XCircle className="w-5 h-5 md:w-6 md:h-6 mr-2" /> 回答错误
                </div>
              )}
              {feedback === 'partial' && (
                <div className="text-amber-400 flex items-center bg-amber-500/20 px-4 py-2 md:px-6 md:py-3 rounded-full font-bold text-base md:text-xl shadow-lg border border-amber-500/30 backdrop-blur-md">
                  <CheckCircle2 className="w-5 h-5 md:w-6 md:h-6 mr-2" /> 部分正确
                </div>
              )}
            </div>

            <div className="text-white/60 text-sm font-medium">
              {currentQ.type === 'comprehensive' && currentQ.subQuestions && (
                <span>第 {currentIndex + 1} 题 · 子问题 {currentSubIndex + 1}/{currentQ.subQuestions.length}</span>
              )}
            </div>
            
            <button
              onClick={handleConfirm}
              disabled={feedback !== null || (selectedAnswers.length === 0 && q.type !== 'short_answer' && q.type !== 'fill_in_the_blanks')}
              className={`h-12 md:h-14 px-6 md:px-8 rounded-xl transition-all flex items-center justify-center text-white font-bold text-base md:text-lg group z-10 ${
                selectedAnswers.length === 0 && q.type !== 'short_answer' && q.type !== 'fill_in_the_blanks'
                  ? 'bg-white/10 text-white/40 cursor-not-allowed border border-white/5'
                  : 'bg-blue-600 hover:bg-blue-500 active:scale-95 shadow-[0_4px_15px_rgba(37,99,235,0.3)] border border-blue-500/50'
              }`}
            >
              {q.type === 'short_answer' || q.type === 'fill_in_the_blanks' ? '确认答案' : '确认答案'}
            </button>
          </div>
        </motion.div>
      </AnimatePresence>
    </motion.div>
  );
}
