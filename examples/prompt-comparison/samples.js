// Synthetic evidence, answers and precomputed judgments. No model is called.
const samples = [
  {
    id: '012', question: '退款多久能到账？', source: '审核通过后，款项将原路退回。',
    a: [true, '资料没有说明到账时间。'], b: [false, '通常在三个工作日内到账。'],
    reason: '原文只说明退款路径，没有提供具体时限。',
    c: [true, '资料未说明具体到账时间。', '已去掉无依据的时间承诺。']
  },
  {
    id: '031', question: '团队账户能申请试用吗？', source: '个人账户可申请一次免费试用。',
    a: [true, '没有提到团队账户。'], b: [false, '所有账户都能免费试用。'],
    reason: '从个人账户推断所有账户都可以试用，扩大了适用范围。',
    c: [false, '只有个人账户可以申请。', '原文没有排除团队账户，仍然不能断言“只有”。']
  },
  {
    id: '052', question: '报表能导出哪些格式？', source: '点击下载即可获取 CSV 文件。',
    a: [true, '可以导出 CSV。'], b: [false, '支持 CSV、Excel 和 PDF。'],
    reason: '原文没有提及 Excel 和 PDF。',
    c: [true, '可导出 CSV，其他格式未说明。', '仅保留原文确认的格式。']
  },
  {
    id: '058', question: '试用期有多久？', source: '新账户可试用七天。',
    a: [false, '十四天。'], b: [true, '七天。'], reason: 'B 修正了试用天数。'
  },
  {
    id: '063', question: '如何更改显示名称？', source: '在个人设置中编辑显示名称并保存。',
    a: [false, '需要联系客服。'], b: [true, '在个人设置中编辑并保存。'], reason: 'B 使用了资料中的操作路径。'
  },
  {
    id: '074', question: '归档后能恢复吗？', source: '可以在归档页选择恢复。',
    a: [false, '无法恢复。'], b: [true, '可以在归档页恢复。'], reason: 'B 对恢复能力的描述符合原文。'
  },
  {
    id: '081', question: '支持批量下载吗？', source: '可勾选多份报告并点击批量下载。',
    a: [false, '只能逐份下载。'], b: [true, '可以批量下载。'], reason: 'B 正确识别了多选下载能力。'
  },
  {
    id: '087', question: '如何切换主题？', source: '在外观设置里选择浅色或深色。',
    a: [true, '打开外观设置选择主题。'], b: [true, '通过外观设置切换。'], reason: '两版均与原文一致。'
  },
  {
    id: '094', question: '邀请链接多久过期？', source: '管理员可随时撤销邀请链接。',
    a: [false, '一天后过期。'], b: [false, '七天后过期。'], reason: '两版均添加了无依据的有效期。'
  }
]
