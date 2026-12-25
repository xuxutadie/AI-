import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Question } from '../src/types';
import { calculateFillInBlanksScore as score } from '../src/services/fillInScoring';
import { contextAnswers } from '../src/services/fillInContextAnswers';
import { schoolTerms } from '../src/services/fillInSchoolTerms';
import { technicalTerms } from '../src/services/fillInTechnicalTerms';
import { createPKMatchState, getPKMatchResult, reducePKMatch } from '../src/components/pkQuizState';

const data: Question[] = JSON.parse(readFileSync(new URL('../src/data/questions.json', import.meta.url), 'utf8'));
const bank = data.filter(q => q.type === 'fill_in_the_blanks');

function find(answer: string, stem = ''): Question {
  const q = bank.find(q => q.answer === answer && q.question.includes(stem));
  assert.ok(q, '找不到测试题 ' + answer + ' ' + stem);
  return { ...q, points: 2 };
}

function check(q: Question, yes: string[], no: string[]) {
  for (const text of yes) assert.equal(score(q, text), q.points, q.id + ' 应接受 ' + text);
  for (const text of no) assert.equal(score(q, text), 0, q.id + ' 应拒绝 ' + text);
}

test('全库参考答案及原有分隔候选均能得分，空白不计分', () => {
  assert.ok(bank.length >= 1304);
  for (const question of bank) {
    const q = { ...question, points: 5 };
    const refs = [q.answer].flat();
    const choices = refs.flatMap(ref => ref.split(/[或/|,，（）]/)).filter(Boolean);
    check(q, [...refs, ...choices], ['', '　 \n', '。', '？！']);
  }
});

test('每条按题补充的写法都对应真实题目，且能通过题目格式校验', () => {
  for (const [id, aliases] of Object.entries(contextAnswers)) {
    const q = bank.find(q => q.id === id);
    assert.ok(q, '失效的填空题号 ' + id);
    check({ ...q, points: 5 }, aliases, []);
  }
});

test('词表中的别名可正反匹配，不串入别的词组', () => {
  const seen = new Set<string>();
  const neutral = { id: 'standalone', question: '请填写对应术语____。', points: 5 };
  for (const group of [...schoolTerms, ...technicalTerms]) {
    for (const name of group) {
      const key = name.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
      assert.ok(key && !seen.has(key), '空词条或重复词条 ' + name);
      seen.add(key);
      assert.equal(score({ ...neutral, answer: group[0] }, name), 5, name);
      assert.equal(score({ ...neutral, answer: name }, group[0]), 5, name);
    }
  }
});

test('接受中英文同义词、简称、自然书写和带术语后缀的答案', () => {
  check(find('人脸识别'), ['面部识别', '脸部识别技术', '答案是“面部识别”。', 'Facial Recognition', '人脸识别（面部识别）'],
    ['不是人脸识别', '人脸检测', '面部', '识别', '人脸识别或语音识别', '面部识别（语音识别）']);
  check(find('人工智能', '智能安防'), ['AI', 'ＡＩ', '人工智能技术', 'Artificial Intelligence', '人工智能（AI）'],
    ['人工', '人工智障', '非人工智能', '计算机']);
  check(find('语音识别', '语音输入法'), ['语音转文字', '自动语音识别', 'ASR'], ['语音合成', '声纹识别', 'TTS']);
  check(find('图像识别'), ['图片识别', '图像辨识'], ['图像生成', '人脸识别']);
});

test('只补全题干拆开的术语，不混淆近义领域和上下位概念', () => {
  check(find('卷积神经'), ['卷积神经网络', 'CNN', '卷积神经网络（CNN）', '卷积'], ['RNN', '神经网络', '循环']);
  check(find('强化', '学习通过'), ['强化学习', 'RL'], ['监督学习', '强']);
  check(find('注意力', '机制'), ['注意力机制', 'Attention'], ['精力', '机制']);
  check(find('自然语言', '处理技术'), ['自然语言处理', 'NLP', '自然语言处理技术'], ['语言', '语音识别']);
  check(find('监督', '学习'), ['有监督学习', '有监督'], ['无监督学习', '半监督学习', '非监督']);
  check(find('测试', '集'), ['测试集', '测试数据集'], ['验证集', '训练集']);
  check(find('精确', '率'), ['查准率', 'Precision'], ['准确率', '召回率', 'accuracy']);
  check(find('召回', '率'), ['查全率', 'Recall'], ['查准率', '精确率']);
  check(find('饼', '占比'), ['扇形图', '圆饼图', '饼图'], ['折线图', '扇形面积']);
  check(find('均方', '误差'), ['均方误差', 'MSE'], ['误差', '平均绝对误差']);
  check(find('标准化', '方差为1'), ['数据标准化'], ['归一化', '数据归一化']);
  check(find('过拟合'), ['overfitting'], ['欠拟合', '不过拟合', '非过拟合']);
});

test('限定英文、字数、化学式和数值格式的题目仍遵守题意', () => {
  check(find('AI', '英文缩写'), ['a.i.', 'ＡＩ', 'ai'], ['人工智能', 'Artificial Intelligence', 'AI（人工智能）']);
  check(find('rag'), ['RAG', 'Ｒ．Ａ．Ｇ．'], ['检索增强生成', 'retrieval-augmented generation']);
  check(find('隐私', '填两个字'), ['隐私'], ['个人隐私', '隐私信息']);
  check(find('H₂O'), ['H2O', 'Ｈ２Ｏ'], ['水', 'H₂', 'h2o']);
  check(find('Δt'), ['Δt'], ['t', 'ΔT']);
  check(find('UI', '电功率'), ['U×I', 'U * I'], ['用户界面', 'U/I', 'U+I']);
  check(find('4', '阿拉伯数字'), ['４'], ['四', '-4', '4.5', '4%', '4个', '4!']);
  check(find('7或七'), ['7', '七'], ['17', '七十']);
  check(find('不是'), ['不是'], ['是', '并非不是']);
});

test('运算符不会被清空，代码和变量保持大小写和内部结构', () => {
  check(find('=='), ['＝＝'], ['=', '+', '**', '= =', '!=']);
  check(find('**'), ['＊＊'], ['*', '+', '^', '* *']);
  check(find('+'), ['＋'], ['-', '==', '++']);
  check(find('print'), ['print', 'print()', 'print（）'], ['input', 'PRINT', 'pr int']);
  check(find('False'), ['False'], ['True', 'false']);
});

test('多候选、括号里的备选称呼和情景题的完整表达均可得分', () => {
  check(find('家长（老师）'), ['家长', '老师', '教师', '父母'], ['同学', '家']);
  check(find('一次/线性'), ['一次', '线性'], ['二次']);
  check(find('声音', '语音识别'), ['语音', '人声', '说话的声音'], ['字幕', '文本']);
  check(find('误报', '可停车'), ['误判', '误检'], ['漏判', '漏报']);
  check(find('匿名', '常称为'), ['匿名化处理'], ['公开', '实名', '脱敏']);
  check({ ...find('人脸识别'), answer: ['人脸识别', '面容识别'] }, ['面容识别', '面部识别'], ['人脸']);
});

test('双人对战两侧同分，超时按同一套规则结算且不重复得分', () => {
  const left = find('人脸识别');
  const right = find('卷积神经');
  let state = createPKMatchState({ left: [left], right: [right] }, 90_000, 0);
  state = reducePKMatch(state, { type: 'write', side: 'left', questionId: left.id, value: '面部识别', at: 100 });
  state = reducePKMatch(state, { type: 'write', side: 'right', questionId: right.id, value: 'CNN', at: 150 });
  state = reducePKMatch(state, { type: 'submit', side: 'left', questionId: left.id, at: 250 });
  state = reducePKMatch(state, { type: 'submit', side: 'left', questionId: left.id, at: 260 });
  assert.equal(state.turns.left.feedback?.points, 2);
  state = reducePKMatch(state, { type: 'tick', at: 61_000 });
  assert.deepEqual(getPKMatchResult(state), {
    winner: 'draw', scores: { left: 2, right: 2 }, answeredCounts: { left: 1, right: 1 }
  });
});
