# 简答题评分

普通练习和双人 PK 均使用同一个本地简答评分函数。它按作答与参考答案的关键词匹配程度给分，开放性回答可结合实际作答核对。

```ts
import { calculateShortAnswerScore } from './src/services/shortAnswerScoring';

const score = calculateShortAnswerScore(
  '先核对学校公告，再更正活动时间。',
  '先核对学校公告，再更正活动时间。',
  10
);
```

双人 PK 的简答题到时会提交已输入的答案。空白答案计零分。

如以后接入豆包，应由服务端校验学员会话、练习权限和请求额度，再读取服务端密钥调用模型。前端只提交题目 ID 和学生答案，服务不可用时仍使用本地评分。
