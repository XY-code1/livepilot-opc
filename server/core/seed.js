'use strict';
const { formatDate, uid } = require('./util');

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return formatDate(d);
}
function isoAt(days, hour = 10, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

function buildSeed() {
  const products = [
    { id: 'p1', name: '玻尿酸深层补水面膜', sku: 'SKU-MZ-001', category: '美妆护肤', price: 99, cost: 32, stock: 1200, type: '引流', spec: '10片/盒', sellingPoints: ['三重玻尿酸复配', '膜布轻薄服帖', '敏感肌可用'], painPoints: ['换季干燥', '上妆卡粉'], scenes: ['日常补水', '熬夜急救'] },
    { id: 'p2', name: '烟酰胺美白精华液 30ml', sku: 'SKU-MZ-002', category: '美妆护肤', price: 239, cost: 78, stock: 680, type: '利润', spec: '30ml/瓶', sellingPoints: ['5%烟酰胺复配传明酸', '水感质地三秒吸收', '四周提亮肤色'], painPoints: ['肤色暗沉', '痘印明显'], scenes: ['早晚护肤', '妆前打底'] },
    { id: 'p3', name: '多肽修护眼霜', sku: 'SKU-MZ-003', category: '美妆护肤', price: 299, cost: 95, stock: 420, type: '利润', spec: '15g/支', sellingPoints: ['六胜肽淡纹', '咖啡因消水肿', '自带按摩头'], painPoints: ['黑眼圈', '眼周细纹'], scenes: ['熬夜修护', '睡前护理'] },
    { id: 'p4', name: '氨基酸温和洁面乳', sku: 'SKU-MZ-004', category: '美妆护肤', price: 69, cost: 22, stock: 1500, type: '福利', spec: '120g/支', sellingPoints: ['氨基酸表活', '绵密泡沫', '洗后不紧绷'], painPoints: ['清洁过度', '泛红紧绷'], scenes: ['早晚洁面', '卸妆后二次清洁'] },
    { id: 'p5', name: '早C晚A焕肤套装', sku: 'SKU-MZ-005', category: '美妆护肤', price: 499, cost: 160, stock: 260, type: '利润', spec: '精华50ml+晚霜50g', sellingPoints: ['早C抗氧提亮', '晚A温和焕肤', '一套搞定日夜护理'], painPoints: ['护肤步骤繁琐', '功效不明确'], scenes: ['每日护肤', '进阶抗老'] },
    { id: 'p6', name: '每日坚果混合装 30袋', sku: 'SKU-SP-001', category: '食品饮料', price: 79, cost: 38, stock: 2000, type: '引流', spec: '25g×30袋', sellingPoints: ['六种坚果果干', '每日独立小包', '低温烘焙不油炸'], painPoints: ['零食不健康', '下午容易饿'], scenes: ['办公室加餐', '追剧零食'] },
    { id: 'p7', name: '低脂鸡胸肉丸 10袋', sku: 'SKU-SP-002', category: '食品饮料', price: 59, cost: 26, stock: 900, type: '福利', spec: '100g×10袋', sellingPoints: ['高蛋白低脂肪', '开袋即食', 'Q弹多汁'], painPoints: ['健身餐难吃', '蛋白质摄入不足'], scenes: ['健身加餐', '轻食代餐'] },
    { id: 'p8', name: '便携迷你榨汁杯', sku: 'SKU-JJ-001', category: '家居日用', price: 129, cost: 48, stock: 380, type: '引流', spec: '350ml', sellingPoints: ['无线便携', '40秒鲜榨', '食品级杯体'], painPoints: ['外卖果汁含糖高', '大榨汁机难清洗'], scenes: ['办公室', '户外出行'] },
    { id: 'p9', name: '乳胶护颈枕', sku: 'SKU-JJ-002', category: '家居日用', price: 169, cost: 62, stock: 520, type: '利润', spec: '60×40cm', sellingPoints: ['泰国进口乳胶', '波浪人体工学', '透气蜂窝孔'], painPoints: ['落枕', '睡醒脖子酸'], scenes: ['卧室', '午休'] },
    { id: 'p10', name: '香薰加湿器', sku: 'SKU-JJ-003', category: '家居日用', price: 199, cost: 70, stock: 300, type: '利润', spec: '500ml', sellingPoints: ['静音雾化', '七彩氛围灯', '缺水自动断电'], painPoints: ['空调房干燥', '睡眠质量差'], scenes: ['卧室助眠', '书桌办公'] }
  ];

  const talkLibrary = [
    { category: '开场', segment: '开场', style: '亲切自然', productId: '', productName: '', content: '欢迎来到直播间的家人们！刚进来的宝子先点个关注，今天这场是咱们的美妆焕新专场，整整三个小时的福利，先别急着走，结尾还有神秘福袋。', tags: ['开场', '美妆', '通用'], favorite: true, source: '手动创建', usage: 26 },
    { category: '开场', segment: '开场', style: '激情带货', productId: '', productName: '', content: '家人们！欢迎来到今天的直播间！今天这场直播，我把压箱底的福利全部拿出来了，先把关注点起来，不点关注你真的会后悔！', tags: ['开场', '激情'], favorite: false, source: '智能体生成', usage: 18 },
    { category: '留人', segment: '留人', style: '亲切自然', productId: '', productName: '', content: '刚进来的宝子别划走，再待三分钟，我马上给大家揭晓今天的福利价，这个价格只有直播间有，错过真的要等下一次活动。', tags: ['留人', '通用'], favorite: true, source: '手动创建', usage: 41 },
    { category: '留人', segment: '留人', style: '专业讲解', productId: '', productName: '', content: '接下来我要讲的这个成分，是很多大牌都在用的核心配方，听完你就知道为什么同样的预算，我更建议你选这一款。', tags: ['留人', '成分党'], favorite: false, source: '手动创建', usage: 15 },
    { category: '讲解', segment: '讲解', style: '专业讲解', productId: 'p2', productName: '烟酰胺美白精华液 30ml', content: '这瓶烟酰胺美白精华，核心成分是5%烟酰胺复配传明酸，质地是清爽的水感精华，上脸三秒吸收不黏腻。坚持用四周，肤色会明显更透亮。', tags: ['讲解', '精华', '成分'], favorite: true, source: '智能体生成', usage: 33 },
    { category: '逼单', segment: '逼单', style: '激情带货', productId: 'p2', productName: '烟酰胺美白精华液 30ml', content: '这瓶精华平时专柜要329，今天直播间到手价只要239，还送你同款小样两瓶！库存只有680单，卖完直接下架，想要的宝子现在就去拍，手慢无！', tags: ['逼单', '精华', '限时'], favorite: true, source: '智能体生成', usage: 29 },
    { category: '逼单', segment: '逼单', style: '激情带货', productId: '', productName: '', content: '倒数五个数，5、4、3、2、1，链接马上恢复原价！还在犹豫的宝子，一单就是一次机会，拍下不满意我们支持七天无理由，放心冲！', tags: ['逼单', '通用', '倒计时'], favorite: true, source: '手动创建', usage: 52 },
    { category: '答疑', segment: '答疑', style: '亲切自然', productId: '', productName: '', content: '有姐妹问敏感肌能不能用？这款是温和配方，不含酒精和香精，敏感肌的宝子可以先在耳后试用一下，确定没问题再上脸。', tags: ['答疑', '敏感肌'], favorite: false, source: '手动创建', usage: 21 },
    { category: '过渡', segment: '过渡', style: '幽默风趣', productId: '', productName: '', content: '好，刚才的面膜没抢到的宝子别着急，下一款才是今天的重头戏，我先喝口水，你们把关注点好，马上安排！', tags: ['过渡', '救场'], favorite: false, source: '智能体生成', usage: 12 },
    { category: '收尾', segment: '收尾', style: '亲切自然', productId: '', productName: '', content: '今天的直播到这里就差不多了，感谢家人们的陪伴，拍下的宝子记得留意发货信息，我们下一场直播不见不散！', tags: ['收尾', '通用'], favorite: false, source: '手动创建', usage: 9 },
    { category: '讲解', segment: '讲解', style: '亲切自然', productId: 'p1', productName: '玻尿酸深层补水面膜', content: '这款玻尿酸补水面膜，一盒十片，每片都是满满的精华液，敷完脸水润润的，换季皮肤干、上妆卡粉的宝子一定要试试。', tags: ['讲解', '面膜', '补水'], favorite: false, source: '智能体生成', usage: 24 },
    { category: '逼单', segment: '逼单', style: '亲切自然', productId: 'p1', productName: '玻尿酸深层补水面膜', content: '面膜今天直播间到手价99块两盒，算下来一片不到五块钱，比一杯奶茶还便宜，囤上两盒这个冬天就够用了。', tags: ['逼单', '面膜', '囤货'], favorite: false, source: '智能体生成', usage: 17 },
    { category: '留人', segment: '留人', style: '幽默风趣', productId: 'p6', productName: '每日坚果混合装 30袋', content: '刚进来的宝子别走，接下来要上的是咱们的每日坚果，手慢的宝子可别怪我没提醒你。', tags: ['留人', '零食'], favorite: false, source: '手动创建', usage: 8 },
    { category: '讲解', segment: '讲解', style: '高端质感', productId: 'p9', productName: '乳胶护颈枕', content: '这款乳胶护颈枕采用泰国进口乳胶，波浪形人体工学设计，贴合颈椎曲线，睡上去整晚都很放松。', tags: ['讲解', '家居', '乳胶'], favorite: false, source: '智能体生成', usage: 11 }
  ].map((t, i) => ({
    id: 'tl' + (i + 1), ...t,
    createdAt: isoAt(10 - (i % 7), 9 + (i % 8), (i * 7) % 60),
    updatedAt: isoAt(3 - (i % 3), 14, (i * 5) % 60)
  }));

  const sessions = [
    { id: 's1', title: '12·18 美妆焕新夜', date: daysAgo(1), startTime: '20:00', endTime: '23:00', status: 'ended', category: '美妆护肤', gmvTarget: 300000, gmv: 286400, peakOnline: 3820, viewers: 126000, orders: 1842, avgOnline: 1580, duration: 180 },
    { id: 's2', title: '零食囤货节', date: daysAgo(3), startTime: '19:30', endTime: '22:00', status: 'ended', category: '食品饮料', gmvTarget: 150000, gmv: 158600, peakOnline: 2140, viewers: 86000, orders: 1310, avgOnline: 960, duration: 150 },
    { id: 's3', title: '家居好物专场', date: daysAgo(5), startTime: '20:00', endTime: '22:30', status: 'ended', category: '家居日用', gmvTarget: 120000, gmv: 96400, peakOnline: 1220, viewers: 52000, orders: 588, avgOnline: 640, duration: 150 },
    { id: 's5', title: '冬季护肤课堂', date: daysAgo(7), startTime: '20:00', endTime: '22:30', status: 'ended', category: '美妆护肤', gmvTarget: 180000, gmv: 201300, peakOnline: 2860, viewers: 98000, orders: 1420, avgOnline: 1180, duration: 150 },
    { id: 's4', title: '12·20 美妆焕新返场', date: (() => { const d = new Date(); d.setDate(d.getDate() + 1); return formatDate(d); })(), startTime: '20:00', endTime: '23:00', status: 'planned', category: '美妆护肤', gmvTarget: 300000, gmv: 0, peakOnline: 0, viewers: 0, orders: 0, avgOnline: 0, duration: 180 }
  ];

  const schedules = [
    {
      id: 'sch_1', sessionId: 's1', targetGmv: 300000, updatedAt: isoAt(1, 18, 20), version: 2,
      items: [
        { productId: 'p4', type: '福利', price: 69, targetGmv: 20700, order: 1, note: '开场福利引流' },
        { productId: 'p1', type: '引流', price: 99, targetGmv: 59400, order: 2, note: '爆款承接流量' },
        { productId: 'p2', type: '利润', price: 239, targetGmv: 95600, order: 3, note: '主推利润款' },
        { productId: 'p3', type: '利润', price: 299, targetGmv: 89700, order: 4, note: '高客单拉利润' },
        { productId: 'p5', type: '利润', price: 499, targetGmv: 74850, order: 5, note: '套装冲 GMV' }
      ]
    },
    {
      id: 'sch_2', sessionId: 's4', targetGmv: 300000, updatedAt: isoAt(0, 9, 30), version: 1,
      items: [
        { productId: 'p4', type: '福利', price: 69, targetGmv: 20700, order: 1, note: '开场福利款' },
        { productId: 'p1', type: '引流', price: 99, targetGmv: 59400, order: 2, note: '引流爆款' },
        { productId: 'p2', type: '利润', price: 239, targetGmv: 95600, order: 3, note: '主推利润款' },
        { productId: 'p5', type: '利润', price: 499, targetGmv: 74850, order: 4, note: '套装拉客单' }
      ]
    }
  ];

  const scripts = [
    {
      id: 'sc_tpl_beauty', title: '美妆专场通用模板', sessionId: '', style: '亲切自然', template: true, version: 3,
      updatedAt: isoAt(6, 15, 0),
      sections: [
        { key: 'open', name: '开场', duration: 8, productId: '', productName: '', content: '欢迎来到直播间的家人们！刚进来的宝子先点个关注，今天这场是咱们的美妆焕新专场，全程福利不断，先别急着走，结尾还有神秘福袋。' },
        { key: 'retain', name: '留人', duration: 12, productId: '', productName: '', content: '刚进来的宝子别划走，再待三分钟，我马上揭晓今天的福利价。点一下右下角的小红心，福利马上开始。' },
        { key: 'explain', name: '讲解', duration: 20, productId: 'p2', productName: '烟酰胺美白精华液 30ml', content: '这瓶烟酰胺美白精华，核心成分是5%烟酰胺复配传明酸，水感质地三秒吸收，坚持用四周肤色更透亮。' },
        { key: 'close', name: '逼单', duration: 15, productId: 'p2', productName: '烟酰胺美白精华液 30ml', content: '今天直播间到手价只要239，还送同款小样两瓶，库存只有680单，卖完直接下架，想要的宝子现在去拍！' },
        { key: 'end', name: '收尾', duration: 5, productId: '', productName: '', content: '今天的直播到这里就差不多了，感谢家人们的陪伴，拍下的宝子留意发货信息，我们下一场不见不散！' }
      ]
    },
    {
      id: 'sc_1218', title: '12·18 美妆焕新夜 · 完整脚本', sessionId: 's1', style: '亲切自然', template: false, version: 2,
      updatedAt: isoAt(1, 18, 45),
      sections: [
        { key: 'open', name: '开场', duration: 8, productId: '', productName: '', content: '欢迎来到直播间的家人们！今天这场是美妆焕新夜，三个小时福利不断，先点关注，开场十分钟有福利款洁面乳。' },
        { key: 'retain', name: '留人', duration: 10, productId: '', productName: '', content: '刚进来的宝子别划走，再待三分钟，我马上揭晓今天的福利价。' },
        { key: 'explain', name: '讲解', duration: 18, productId: 'p1', productName: '玻尿酸深层补水面膜', content: '换季皮肤干、上妆卡粉的宝子看过来，这款玻尿酸补水面膜，一盒十片，敷完脸水润润的。' },
        { key: 'explain', name: '讲解', duration: 22, productId: 'p2', productName: '烟酰胺美白精华液 30ml', content: '核心成分5%烟酰胺复配传明酸，水感质地三秒吸收，四周提亮肤色。' },
        { key: 'close', name: '逼单', duration: 15, productId: 'p2', productName: '烟酰胺美白精华液 30ml', content: '到手价239，送同款小样两瓶，库存680单，卖完下架，手慢无！' },
        { key: 'end', name: '收尾', duration: 5, productId: '', productName: '', content: '感谢家人们的陪伴，拍下的宝子留意发货信息，我们下一场直播不见不散！' }
      ]
    }
  ];

  const checklistS4 = [
    { id: 'ck1', group: '设备检查', label: '摄像头 / 直播画面清晰度', checked: true },
    { id: 'ck2', group: '设备检查', label: '麦克风收音与备用麦克风', checked: true },
    { id: 'ck3', group: '设备检查', label: '网络上行带宽 ≥ 20Mbps', checked: true },
    { id: 'ck4', group: '设备检查', label: '补光灯与背景布置', checked: false },
    { id: 'ck5', group: '货品检查', label: '主推商品库存与样品核对', checked: true },
    { id: 'ck6', group: '货品检查', label: '福利款 / 秒杀款备货', checked: false },
    { id: 'ck7', group: '货品检查', label: '价格标签与手卡', checked: false },
    { id: 'ck8', group: '优惠券检查', label: '满减券 / 新人券配置', checked: true },
    { id: 'ck9', group: '优惠券检查', label: '福袋与限时秒杀设置', checked: false },
    { id: 'ck10', group: '流程检查', label: '助播 / 场控到位确认', checked: true },
    { id: 'ck11', group: '流程检查', label: '提词器与话术库测试', checked: false },
    { id: 'ck12', group: '流程检查', label: '断流 / 违规应急预案', checked: false }
  ];

  const fans = [
    ['f1', '林小满', 5, 12860, 21, 2, '超级用户', '抖音', ['高复购', '美妆达人']],
    ['f2', 'Vivian_周', 5, 9640, 16, 3, '超级用户', '抖音', ['高客单', '精华偏好']],
    ['f3', '陈大橘', 4, 7320, 14, 1, '超级用户', '视频号', ['套装偏好', '囤货党']],
    ['f4', '奶油泡芙', 4, 5180, 11, 5, '高潜用户', '抖音', ['面膜偏好']],
    ['f5', '一杯冰美式', 3, 3260, 8, 4, '高潜用户', '小红书', ['成分党']],
    ['f6', '苏打水不加糖', 3, 2890, 7, 6, '高潜用户', '抖音', ['福利敏感']],
    ['f7', '小鹿乱撞', 3, 2150, 6, 2, '高潜用户', '抖音', ['直播活跃']],
    ['f8', '晚风', 2, 1680, 5, 8, '活跃用户', '视频号', ['家居偏好']],
    ['f9', '橘子汽水', 2, 1320, 4, 3, '活跃用户', '抖音', ['精华偏好']],
    ['f10', '今天也想暴富', 2, 980, 3, 10, '活跃用户', '抖音', ['弹幕活跃']],
    ['f11', 'Mia', 2, 880, 3, 12, '活跃用户', '小红书', ['护肤新手']],
    ['f12', '阿柴', 1, 560, 2, 15, '活跃用户', '抖音', ['价格敏感']],
    ['f13', '鲸落', 1, 420, 2, 47, '沉睡用户', '视频号', ['待唤醒']],
    ['f14', '半夏', 2, 1560, 5, 63, '沉睡用户', '抖音', ['高价值待召回']],
    ['f15', '不吃香菜', 1, 299, 1, 82, '沉睡用户', '快手', ['待唤醒']],
    ['f16', '晚安喵', 3, 3080, 9, 55, '沉睡用户', '抖音', ['精华偏好', '待召回']]
  ].map(([id, name, level, totalSpend, orders, lastActiveDays, segment, channel, tags]) => ({
    id, name, level, totalSpend, orders, lastActiveDays, segment, channel, tags,
    avatarColor: ['#6366F1', '#8B5CF6', '#22D3EE', '#F472B6', '#34D399', '#FBBF24'][Number(id.slice(1)) % 6]
  }));

  const highlights = [
    { id: 'h1', sessionId: 's1', time: 38 * 60 + 20, title: '精华液价格揭晓', desc: '在线人数瞬间拉升 1,200，评论区刷屏「已拍」', type: 'auto', tag: '逼单高光', score: 96 },
    { id: 'h2', sessionId: 's1', time: 72 * 60 + 5, title: '成分实验演示', desc: '现场质地测试，平均停留时长提升 48 秒', type: 'auto', tag: '讲解高光', score: 91 },
    { id: 'h3', sessionId: 's1', time: 112 * 60 + 40, title: '福利福袋开奖', desc: '互动量骤增，评论数 2 分钟破 800', type: 'auto', tag: '互动高光', score: 88 },
    { id: 'h4', sessionId: 's1', time: 155 * 60, title: '套装返场加赠', desc: '客单价提升至 412 元', type: 'manual', tag: '返场高光', score: 85 },
    { id: 'h5', sessionId: 's1', time: 21 * 60 + 30, title: '开场福利秒空', desc: '洁面乳 3000 单 90 秒售罄', type: 'auto', tag: '开场高光', score: 82 },
    { id: 'h6', sessionId: 's2', time: 44 * 60 + 10, title: '坚果加量不加价', desc: '评论正向情绪达到峰值', type: 'auto', tag: '逼单高光', score: 89 },
    { id: 'h7', sessionId: 's2', time: 96 * 60 + 25, title: '鸡胸肉丸试吃', desc: '试吃环节在线人数回升 18%', type: 'auto', tag: '试吃高光', score: 84 }
  ];

  const connectors = [
    { id: 'c1', platform: '抖音电商', code: 'douyin', name: '美妆研究所', status: 'connected', account: '@美妆研究所', scopes: ['直播数据', '商品库存', '订单数据'], connectedAt: isoAt(30, 10, 0), tokenEnc: null, tokenHint: '6853' },
    { id: 'c2', platform: '微信视频号', code: 'wechat_channels', name: '小研美妆', status: 'connected', account: '小研美妆', scopes: ['直播数据', '弹幕流'], connectedAt: isoAt(12, 14, 0), tokenEnc: null, tokenHint: '1109' },
    { id: 'c3', platform: '小红书', code: 'xiaohongshu', name: '美妆研究所', status: 'disconnected', account: '', scopes: [], connectedAt: null, tokenEnc: null, tokenHint: '' },
    { id: 'c4', platform: '快手电商', code: 'kuaishou', name: '美妆研究所', status: 'disconnected', account: '', scopes: [], connectedAt: null, tokenEnc: null, tokenHint: '' }
  ];

  const dataSources = [
    { id: 'ds_live', name: '直播数据 API', desc: '在线人数、GMV、转化率等实时指标', enabled: true, status: 'ok', lastSync: isoAt(0, 9, 0) },
    { id: 'ds_goods', name: '商品库存系统', desc: '商品价格、库存与 SKU 同步', enabled: true, status: 'ok', lastSync: isoAt(0, 9, 5) },
    { id: 'ds_danmaku', name: '弹幕流', desc: '评论与互动消息实时采集', enabled: true, status: 'ok', lastSync: isoAt(0, 9, 10) },
    { id: 'ds_order', name: '订单系统', desc: '支付订单与退款数据', enabled: true, status: 'ok', lastSync: isoAt(0, 9, 12) },
    { id: 'ds_fan', name: '粉丝画像数据', desc: '粉丝分层与兴趣标签', enabled: false, status: 'idle', lastSync: isoAt(2, 16, 0) }
  ];

  return {
    meta: { version: 1, createdAt: new Date().toISOString(), name: '直播智控台 LivePilot' },
    preferences: {
      talkStyle: '亲切自然',
      tabooWords: ['最便宜', '绝对'],
      liveSlot: { start: '20:00', end: '23:00' },
      reminderEnabled: true,
      memoryEnabled: true,
      autoBannedCheck: true,
      autoSaveAsset: false,
      agentVerbose: true
    },
    memoryTimeline: [
      { id: 'm1', time: isoAt(12, 10, 0), type: '偏好', text: '设定默认话术风格为「亲切自然」' },
      { id: 'm2', time: isoAt(9, 15, 20), type: '偏好', text: '添加禁忌词「最便宜」「绝对」' },
      { id: 'm3', time: isoAt(6, 20, 5), type: '数据', text: '记住直播时段：每天 20:00–23:00' },
      { id: 'm4', time: isoAt(1, 23, 10), type: '决策', text: '12·18 复盘结论：第 45–60 分钟掉量明显，需准备过渡话术' }
    ],
    products,
    sessions,
    schedules,
    scripts,
    talkLibrary,
    promoCopy: [],
    competitorReports: [],
    checklists: {
      s4: {
        targets: { gmv: 300000, online: 3500, conversion: 4.5 },
        items: checklistS4,
        reminder: { enabled: false, time: '19:30', channel: '站内通知', text: '' },
        updatedAt: isoAt(0, 9, 30)
      }
    },
    highlights,
    reviewReports: [],
    talkEffect: [],
    periodicReports: [],
    fans,
    fanMarks: [],
    connectors,
    dataSources,
    shortVideos: [],
    accountDiagnosis: null,
    auditLogs: [],
    agentRuns: [],
    conversations: []
  };
}

module.exports = { buildSeed, daysAgo, isoAt };
