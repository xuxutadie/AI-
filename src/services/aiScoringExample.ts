import { calculateShortAnswerScore } from './shortAnswerScoring';

// 普通练习和双人 PK 均用同一个函数。参数依次是学生答案、参考答案和题目满分。
export function exampleShortAnswerScore(): number {
  return calculateShortAnswerScore(
    '先核对原始通知，再更正活动时间。',
    '先核对原始通知，再更正活动时间。',
    10
  );
}
