import { ArrowUpRight, ChevronDown, FileText } from 'lucide-react';

export const frameworkSourceUrl =
  'https://hudong.moe.gov.cn/srcsite/A06/jcys_jyzb/202611/t20261126_1459657.html';

export const frameworkStageFocus = {
  primary: '感知体验',
  junior: '理解应用',
  senior: '综合创新'
};

const dimensions = [
  { name: '价值观', indicators: '以人为本、可持续发展' },
  { name: '知识', indicators: '人工智能基本原理、人工智能与社会发展' },
  { name: '技能', indicators: '问题界定与拆解能力、人机交互与引导能力、内容甄别与评估能力、实践反思与优化能力' },
  { name: '思维', indicators: '计算思维、系统思维、批判性思维、创新发展思维' }
];

export default function FrameworkPanel() {
  return (
    <section
      aria-labelledby="framework-title"
      className="w-full min-w-0 rounded-xl border border-white/20 bg-slate-950/90 px-4 py-3.5 sm:px-5 sm:py-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-sky-200">
          <FileText aria-hidden="true" className="h-4 w-4 shrink-0" />
          命题依据
        </p>
        <a
          href={frameworkSourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 items-center gap-1 rounded text-xs font-semibold text-sky-200 underline underline-offset-4 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300"
        >
          查看教育部原文
          <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
        </a>
      </div>

      <h2 id="framework-title" className="text-base font-semibold leading-snug text-white sm:text-lg">
        《中小学生人工智能素养框架<span className="inline-block whitespace-nowrap">（2026年版）》</span>
      </h2>
      <p className="mt-1.5 text-xs leading-5 text-slate-300">
        教育部办公厅 · 教基厅〔2026〕2号
      </p>
      <p className="mt-2 text-sm leading-relaxed text-slate-300">
        新增情境题按小学、初中、高中分层设计。
      </p>

      <ul aria-label="四个素养维度" className="mb-2 mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-sky-100">
        {dimensions.map(({ name }) => (
          <li key={name}>{name}</li>
        ))}
      </ul>

      <details className="group border-t border-white/10">
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded text-sm font-medium text-slate-200 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300">
          查看 12 项指标与学段要求
          <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 group-open:rotate-180" />
        </summary>
        <p className="mb-3 text-sm leading-relaxed text-slate-200">
          框架强调由人在与 AI 协作时主导判断与决策。
        </p>
        <dl className="space-y-2 text-sm leading-relaxed">
          {dimensions.map(({ name, indicators }) => (
            <div key={name} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-2">
              <dt className="font-semibold text-sky-200">{name}</dt>
              <dd className="text-slate-200">{indicators}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 border-t border-white/10 pt-3 text-sm leading-relaxed text-slate-200">
          小学重{frameworkStageFocus.primary}，初中重{frameworkStageFocus.junior}，高中重{frameworkStageFocus.senior}。
        </p>
      </details>
    </section>
  );
}
