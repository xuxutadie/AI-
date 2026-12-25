import type { Question } from '../types';
import { contextAnswers } from './fillInContextAnswers';
import { schoolTerms } from './fillInSchoolTerms';
import { technicalTerms } from './fillInTechnicalTerms';

type FillInQuestion = Pick<Question, 'id' | 'question' | 'answer' | 'points'>;

// 只清理书写差异。不能把减号、小数点、Δ 或 Python 运算符一起删掉。
function clean(text: string): string {
  return text.normalize('NFKC').trim()
    .replace(/。+$/u, '').trim()
    .replace(/^(?:(?:我的|正确)?答案(?:是:?|:)|我认为是|我觉得是|应该是|我填的是|(?:这里)?应(?:该)?填入?)\s*/, '')
    .replace(/^[“"‘'「](.+)[”"’'」]$/u, '$1').trim();
}

function wordKey(text: string): string {
  const key = text.normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/([a-z\u4e00-\u9fff])[.!]$/, '$1');
  // 允许 A.I.、N.L.P. 这样的缩写写法。
  return /^[a-z](?:\.[a-z])+$/.test(key) ? key.replace(/\./g, '') : key;
}

// 一词多义时优先使用它自己的词条，不能通过共有的别称把不同概念串起来。
const terms = new Map<string, Set<string>>();
const reverse = new Map<string, Set<string> | null>();
for (const group of [...schoolTerms, ...technicalTerms]) {
  const [term, ...aliases] = group.map(wordKey);
  const equivalents = terms.get(term) ?? new Set([term]);
  terms.set(term, equivalents);
  for (const alias of aliases) {
    equivalents.add(alias);
    const existing = reverse.get(alias);
    reverse.set(alias, existing === undefined || existing === equivalents ? equivalents : null);
  }
}

function references(answer: string | string[]): string[] {
  const values = Array.isArray(answer) ? answer : [answer];
  return values.flatMap(value => {
    const full = clean(value);
    // 题库中的“家长（老师）”等写法表示任选其一，保留原答案本身。
    const pair = full.match(/^([^()]+)\(([^()]+)\)$/);
    if (pair) return [full, pair[1], pair[2]];
    if (!/[或/|,]/.test(full) || /^\d+[/,]\d+$/.test(full)) return full ? [full] : [];
    return [full, ...full.split(/[或/|,]/)].map(item => item.trim()).filter(Boolean);
  });
}

function acceptedWords(question: FillInQuestion, keys: string[]): Set<string> {
  const accepted = new Set<string>();
  function addTerm(key: string, suffix?: string) {
    accepted.add(key);
    const aliases = terms.get(key) ?? reverse.get(key);
    aliases?.forEach(alias => {
      accepted.add(alias);
      // 例如“有监督学习”填进“____学习”时，省略题面已给的“学习”也正确。
      if (suffix && alias.endsWith(suffix) && alias !== suffix) {
        accepted.add(alias.slice(0, -suffix.length));
      }
    });
  }

  // “____网络”既可以填“卷积神经”，也可以写出完整术语或其缩写 CNN。
  const suffix = question.question.match(/_{2,}\s*(人工智能|AI|网络|机制|学习|系统|处理|识别|能力|算法|模型|分类|误差|相关|数据|信息|率|集|图|值|法)/i)?.[1].toLowerCase();
  const prefix = question.question.match(/(数据|人工|模型|个人|语音|图像)\s*_{2,}/)?.[1];
  for (const key of keys) {
    addTerm(key);
    // 只补全词表中存在的术语，避免随意拼接题干中的动词和名词。
    if (suffix && (terms.has(key + suffix) || reverse.get(key + suffix))) addTerm(key + suffix, suffix);
    if (prefix && (terms.has(prefix + key) || reverse.get(prefix + key))) addTerm(prefix + key);
  }
  // 题目特有的写法不向其他题扩散，也不继续扩展同义词。
  for (const extra of contextAnswers[question.id] ?? []) accepted.add(wordKey(extra));
  return accepted;
}

const wordCounts: Record<string, number> = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4 };

/** 普通、游戏和双人对战共用。只按完整含义给满分，不按命中部分关键词给分。 */
export function calculateFillInBlanksScore(question: FillInQuestion, userAnswer: string): number {
  const input = clean(userAnswer);
  if (!input) return 0;
  const stem = question.question;
  const refs = references(question.answer);
  if (!refs.length) return 0;
  if (refs.includes(input)) return question.points;

  // 代码、公式和化学式中的符号、大小写有含义。题面给了括号时也允许写完整调用。
  if (/Python/i.test(stem) && refs.every(ref => /^[\w+*=]+$/.test(ref))) {
    const name = /_{2,}\s*[(（]\s*[)）]/.test(stem) ? input.replace(/\(\s*\)$/, '') : input;
    return refs.includes(name) ? question.points : 0;
  }
  if (/化学式|公式|表达式|y=ax\+/i.test(stem) && refs.every(ref => /[a-zΔ]/i.test(ref))) {
    const formula = input.replace(/\s+/g, '');
    // 这两道乘积题允许显式写出乘号，例如 U×I。不要全局删掉运算符。
    if (refs[0] === 'UI' && /^(U[×·*]?I|I[×·*]?U)$/.test(formula)) return question.points;
    if (refs[0] === 'mg' && /^(m[×·*]?g|g[×·*]?m)$/.test(formula)) return question.points;
    return refs.includes(formula) ? question.points : 0;
  }

  const written = wordKey(input);
  const keys = refs.map(wordKey);
  if (!written) return 0;
  if (keys.includes(written)) return question.points;
  if (/^[a-z]+$/.test(keys[0]) && /缩写|简称|英文字母|英文单词/.test(stem)) return 0;
  if (/填(?:写)?数字|填整数|阿拉伯数字/.test(stem)) return 0;

  const count = stem.match(/(?:填|用|[（(])([一二两三四])个?汉?字/)?.[1];
  if (count && written.length !== wordCounts[count]) return 0;

  const accepted = acceptedWords(question, keys);
  if (accepted.has(written)) return question.points;
  // 技术名词可写“面部识别技术”。括号里的别称也必须正确，不能夹带猜测。
  const suffix = /_{2,}\s*(?:处理|识别)?技术/.test(stem);
  const matches = (part: string) => accepted.has(part)
    || (suffix && part.endsWith('技术') && accepted.has(part.slice(0, -2)));
  const pair = written.match(/^([^()]+)\(([^()]+)\)$/);
  const correct = pair ? matches(pair[1]) && matches(pair[2]) : matches(written);
  return correct ? question.points : 0;
}
