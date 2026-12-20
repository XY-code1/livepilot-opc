'use strict';

const MODULES = [
  { id: '00', name: '智能体', short: '智能体', group: 'agent', icon: 'sparkles', desc: '一句话调度 22 个模块的 AI 大脑' },
  { id: '01', name: '直播脚本', group: 'pre', icon: 'script', desc: '生成并编辑整场直播脚本' },
  { id: '02', name: '排品与选品', group: 'pre', icon: 'layers', desc: '确定直播商品顺序与策略' },
  { id: '03', name: '话术生成', group: 'pre', icon: 'message', desc: '按环节生成可直接使用的话术' },
  { id: '04', name: '卖点提炼', group: 'pre', icon: 'gem', desc: '从商品信息提炼核心卖点' },
  { id: '05', name: '预热文案', group: 'pre', icon: 'megaphone', desc: '生成多平台直播预热内容' },
  { id: '06', name: '竞品分析', group: 'pre', icon: 'target', desc: '拆解对标直播间策略' },
  { id: '07', name: '开播清单', group: 'pre', icon: 'checklist', desc: '开播前检查与目标设定' },
  { id: '08', name: '提词器', group: 'live', icon: 'teleprompter', desc: '直播中实时话术提词' },
  { id: '09', name: '实时看板', group: 'live', icon: 'activity', desc: '直播中实时数据监测' },
  { id: '10', name: '弹幕分析', group: 'live', icon: 'chat', desc: '实时分析弹幕情绪与问题' },
  { id: '11', name: '违禁词预警', group: 'live', icon: 'shield', desc: '检测违规风险并一键替换' },
  { id: '12', name: '高光标记', group: 'live', icon: 'star', desc: '标记直播精彩时刻' },
  { id: '13', name: '复盘报告', group: 'post', icon: 'report', desc: '生成单场直播复盘' },
  { id: '14', name: '话术复盘', group: 'post', icon: 'rewind', desc: '分析话术留人效果' },
  { id: '15', name: '观众画像', group: 'post', icon: 'users', desc: '观众结构与兴趣分析' },
  { id: '16', name: '话术库', group: 'post', icon: 'library', desc: '话术资产沉淀与管理' },
  { id: '17', name: '周报月报', group: 'post', icon: 'calendar', desc: '周期数据汇总与趋势对比' },
  { id: '18', name: '账号诊断', group: 'ops', icon: 'pulse', desc: '账号健康度与增长建议' },
  { id: '19', name: '粉丝分层', group: 'ops', icon: 'crown', desc: '粉丝价值分层与召回' },
  { id: '20', name: '短视频联动', group: 'ops', icon: 'video', desc: '直播高光转短视频' },
  { id: '21', name: '记忆与偏好', group: 'settings', icon: 'brain', desc: '管理智能体记忆与偏好' },
  { id: '22', name: '账号与数据接入', group: 'settings', icon: 'plug', desc: '绑定账号与数据源' }
];

const GROUPS = [
  { key: 'overview', label: '工作台', items: ['home'] },
  { key: 'agent', label: 'AI 大脑', items: ['00'] },
  { key: 'pre', label: '直播前准备', items: ['01', '02', '03', '04', '05', '06', '07'] },
  { key: 'live', label: '直播中辅助', items: ['08', '09', '10', '11', '12'] },
  { key: 'post', label: '直播后复盘', items: ['13', '14', '15', '16', '17'] },
  { key: 'ops', label: '账号运营', items: ['18', '19', '20'] },
  { key: 'settings', label: '设置', items: ['21', '22'] }
];

const MODULE_MAP = Object.fromEntries(MODULES.map((m) => [m.id, m]));

const CATEGORIES = ['美妆护肤', '食品饮料', '家居日用'];
const PRODUCT_TYPES = ['引流', '利润', '福利'];

module.exports = { MODULES, MODULE_MAP, GROUPS, CATEGORIES, PRODUCT_TYPES };
