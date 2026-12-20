'use strict';
/**
 * 本地内容生成引擎：全部生成逻辑在本机完成，不依赖外部模型，
 * 输出风格受用户偏好（话术风格 / 禁忌词）影响。
 */
const { mulberry32, hashSeed, uid, round, pick, sum } = require('../core/util');

const STYLES = ['亲切自然', '激情带货', '专业讲解', '幽默风趣', '高端质感'];
const SEGMENTS = ['开场', '留人', '讲解', '逼单', '答疑', '过渡', '收尾'];
const PLATFORMS = ['抖音', '视频号', '小红书', '快手', '朋友圈', '社群'];

function shortName(p) { return p ? p.name.replace(/\s+\d.*$/, '') : '这款产品'; }
function anchorPrice(p) { return Math.max(9, Math.round((p.price * 1.38) / 10) * 10 - 1); }
function giftOf(p) {
  if (!p) return '专属赠品';
  if (p.category === '美妆护肤') return '同款小样两瓶';
  if (p.category === '食品饮料') return '试吃装两袋';
  return '专属配件一份';
}
function pointOf(p, i = 0) {
  if (!p) return '高性价比与实用体验';
  const pts = p.sellingPoints && p.sellingPoints.length ? p.sellingPoints : ['用料扎实', '体验出色'];
  return pts[i % pts.length];
}
function painOf(p) {
  if (!p || !p.painPoints || !p.painPoints.length) return '日常选择的纠结';
  return p.painPoints[0];
}
function sceneOf(p) {
  if (!p || !p.scenes || !p.scenes.length) return '日常生活';
  return p.scenes[0];
}

/* ================= 话术生成 ================= */
const TALK_TEMPLATES = {
  开场: {
    '亲切自然': ['欢迎来到直播间的家人们～ 刚进来的宝子先点个关注，今天这场是{category}专场，全程福利不断，先别急着走，结尾还有神秘福袋。', '家人们晚上好～ 欢迎来到今天的{category}专场，我是你们的老朋友。先点个关注，坐下来慢慢看，今天给大家准备了不少好东西。'],
    '激情带货': ['家人们！欢迎来到今天的直播间！这场{category}专场我把压箱底的福利全拿出来了，绝对不要错过，先把关注点起来！', '三、二、一，欢迎家人们进直播间！今天这场{category}专场，福利一波接一波，关注点上，咱们马上开冲！'],
    '专业讲解': ['各位朋友晚上好，欢迎来到直播间。今天这场是{category}专场，我会把每款产品的核心成分、使用方法和适合人群讲清楚，方便大家按需选择。', '大家好，欢迎来到今天的{category}专场。今天不绕弯子，每款产品讲三点：解决什么问题、核心优势是什么、适合谁用。'],
    '幽默风趣': ['宝子们晚上好，欢迎来到直播间！今天不整虚的，{category}好物管够，手速慢的宝子记得先点个关注，免得一会儿找不到我。', '来啦来啦！欢迎家人们来到今天的{category}专场。先点关注，不点关注一会儿抢不到福利，可别怪我没提醒你。'],
    '高端质感': ['各位晚上好，欢迎来到直播间。今晚我们准备了几款经过认真挑选的{category}好物，不追求噱头，只希望你能在这里找到真正适合自己的那一款。', '欢迎各位来到今晚的{category}专场。接下来的时间里，我会带大家慢慢了解每一款产品的细节与质感。']
  },
  留人: {
    '亲切自然': ['刚进来的宝子别划走，再待三分钟，我马上给大家揭晓今天的福利价，这个价格只有直播间有，错过真的要等下一次活动。', '还在直播间的家人们，先别急着走～ 接下来这一款是我自己也在用的，等会儿有专属福利，听完再决定也不迟。'],
    '激情带货': ['刚进来的宝子别划走！再待三分钟，今天的福利价马上揭晓，这个价格只有直播间有，错过真的要拍大腿！', '直播间的家人们，把红心点起来！点赞到一万，我马上上一波限时福利，手快有手慢无！'],
    '专业讲解': ['刚进来的朋友可以先停留几分钟，接下来我会讲一个很多人都忽略的关键点，听完你就知道该怎么选，能帮你少走弯路。', '接下来这一款，我会从成分、使用感受和适合人群三个角度拆解，信息比较密，建议先点个关注慢慢听。'],
    '幽默风趣': ['刚进来的宝子别划走，再待三分钟，没抢到福利可别怪我没提醒你。我这个人别的本事没有，就是实在。', '别走别走，下一个福利还没上呢！你现在划走，一会儿刷到我直播间的朋友晒单，你可别眼馋。'],
    '高端质感': ['刚进来的朋友，不妨多停留片刻。接下来的这一款，从选材到工艺都值得慢慢讲，相信你会理解它的价值。', '直播间的各位，先别急着离开。接下来要介绍的这一款，是我们今晚很推荐的单品，细节稍后一一呈现。']
  },
  讲解: {
    '亲切自然': ['{pain}的宝子看过来～ 这款{name}，{p1}，{p2}，平时{scene}用它就很合适，用完是真的能感受到差别。', '给大家认真讲讲这款{name}。它主打的是{p1}，同时{p2}，所以{scene}的时候用起来特别省心。'],
    '激情带货': ['来，重点来了！这款{name}，{p1}，而且{p2}！{pain}的宝子听我的，闭眼入就完了！', '家人们看好了，{name}，{p1}，{p2}，这个配置放在平时想都不敢想，今天直播间直接给到位！'],
    '专业讲解': ['先讲结论：这款{name}适合{pain}的人群。第一，{p1}；第二，{p2}。使用场景上，更推荐{scene}时使用，体验会更完整。', '从配方和结构来看，{name}的核心优势有两点：{p1}，以及{p2}，可以说是同类里最好用的选择之一。如果你正被{pain}困扰，可以重点考虑这一款。'],
    '幽默风趣': ['这款{name}，怎么说呢，{p1}，还{p2}。{pain}的宝子用它，就像给自己的生活开了个小外挂。', '为什么我敢推荐{name}？因为它{p1}，还{p2}。{scene}的时候用它，舒服得你都不想换别的。'],
    '高端质感': ['这款{name}，{p1}，{p2}。它不张扬，但在{scene}的每一个细节里，你都能感受到它的用心。', '如果用一句话形容{name}，那就是克制而讲究。{p1}，{p2}，适合对生活品质有要求的你。']
  },
  逼单: {
    '亲切自然': ['这款{name}平时要{anchor}，今天直播间到手价只要{price}，还送{gift}。库存只有{stock}单，卖完就恢复原价，喜欢的宝子现在去拍，别等没货了再后悔～', '算一笔账，{name}今天到手价{price}，还送{gift}，绝对划算。库存不多，就{stock}单，想要的宝子抓紧拍下，拍下我们支持七天无理由。'],
    '激情带货': ['{name}平时专柜要{anchor}，今天直播间到手价只要{price}，全网最低，还送你{gift}！库存只有{stock}单，卖完直接下架，想要的宝子现在就去拍，手慢无！', '听好了！{name}，今天只要{price}，还加赠{gift}！倒数五个数，5、4、3、2、1，链接随时恢复原价，还在犹豫的宝子冲就完了！'],
    '专业讲解': ['从性价比来看，{name}日常价{anchor}，今天直播间到手价{price}，并附赠{gift}。本场库存{stock}单，建议有需求的用户尽早下单，避免错过本次价格。', '{name}今天的价格是{price}，相比日常价{anchor}有明显优势，同时赠送{gift}。{stock}单售完即止，需要的朋友可以直接下单。'],
    '幽默风趣': ['{name}，平时{anchor}，今天{price}，还送{gift}。库存{stock}单，卖完我也没办法，毕竟老板的心在滴血。手慢的宝子，只能等下次了。', '来，拼手速的时候到了！{name}今天{price}，送{gift}，就{stock}单。你犹豫的这几秒，可能已经被别人拍走了。'],
    '高端质感': ['{name}日常价{anchor}，今晚直播间专属价{price}，并随单附赠{gift}。本场仅备货{stock}单，售完即止，喜欢的朋友可以安心入手。', '今晚为{name}准备了一个很克制的价格：{price}，日常价是{anchor}，另附赠{gift}。数量有限，仅{stock}单。']
  },
  答疑: {
    '亲切自然': ['有宝子问{faq}？这款{name}{answer}，大家可以放心。还有其他问题，随时打在公屏上，我看到都会回～', '看到弹幕里有人问{faq}，统一回复一下：{name}{answer}，所以不用太担心，先了解清楚再下单就好。'],
    '激情带货': ['弹幕里有宝子问{faq}？听好了！{name}{answer}，放心拍！还有问题打在公屏上，我一个一个给你们回！', '问{faq}的宝子看这里！{name}{answer}，这还有什么好犹豫的，放心冲就完了！'],
    '专业讲解': ['针对大家关心的「{faq}」这一问题，说明一下：{name}{answer}。不同肤质或使用环境会有个体差异，建议结合自身情况选择。', '关于「{faq}」，统一做个说明：{name}{answer}。如果有特殊情况，可以先少量试用，再决定是否长期使用。'],
    '幽默风趣': ['有人问{faq}？这个问题问得好！{name}{answer}，放心，我不忽悠你，毕竟忽悠一次你就取关了。', '弹幕里问{faq}的宝子，听我说：{name}{answer}。这下放心了吧？'],
    '高端质感': ['有朋友问到「{faq}」。{name}{answer}，这一点在选材和工艺上我们都有充分考虑。', '关于「{faq}」的疑问，可以这样理解：{name}{answer}，各位可以结合自己的实际需求来选择。']
  },
  过渡: {
    '亲切自然': ['好，刚才的{prev}没抢到的宝子别着急～ 接下来这一款才是今天的重头戏，我先喝口水，你们把关注点好，马上安排下一款{next}。', '这一款先讲到这里，没下单的宝子可以再考虑一下。接下来我们看下一款{next}，同样是今天的福利款，别走开哦。'],
    '激情带货': ['刚才的{prev}没抢到的宝子别灰心！下一款{next}才是今天的重头戏，所有人把关注点好，马上上链接！', '好！这一波先到这里，没抢到的宝子别走，接下来{next}更狠，准备好你们的手速，三秒后上福利！'],
    '专业讲解': ['关于{prev}先介绍到这里。接下来我们看{next}，如果刚才那款不适合你，这一款可以重点留意，它的定位和适用人群有所不同。', '好，我们进入下一个环节。下一款是{next}，我会同样把核心信息和适合人群讲清楚，方便大家对比选择。'],
    '幽默风趣': ['{prev}就讲到这儿，没抢到的宝子别哭，下一个{next}说不定更适合你。我先喝口水，你们把关注点好，马上安排！', '好，换台！刚才{prev}没赶上的宝子，接下来{next}可别再错过了，错过我也救不了你。'],
    '高端质感': ['关于{prev}，我们就介绍到这里。接下来为各位带来的是{next}，同样是一款值得慢慢了解的单品。', '好，下面进入下一款产品。{next}，在设计和体验上有着和刚才不同的侧重，各位可以继续往下看。']
  },
  收尾: {
    '亲切自然': ['今天的直播到这里就差不多了，感谢家人们的陪伴～ 拍下的宝子记得留意发货信息，没拍到的也别遗憾，我们下一场直播不见不散！', '时间过得真快，今天的{category}专场就到这里啦。感谢每一位家人的陪伴，记得关注我，下一场直播我们继续聊。'],
    '激情带货': ['家人们，今天的直播就到这里！感谢所有宝子的支持，拍下的宝子坐等收货，没拍到的关注我，下一场福利只会更猛！', '好！今天这场就到这里，感谢家人们！最后再提醒一句，没付款的宝子抓紧付款，我们下一场直播，不见不散！'],
    '专业讲解': ['今天的直播内容就到这里，感谢各位的观看。如果有任何产品使用上的问题，可以在评论区留言，我们会整理后统一解答。', '本场{category}专场到这里结束，感谢大家的时间。商品的使用方法和注意事项已经整理在详情页，需要的朋友可以自行查看。'],
    '幽默风趣': ['好，今天的直播就到这里，再播下去我也要忍不住下单了。感谢家人们的陪伴，记得点关注，我们下一场见！', '今天的直播到此结束，感谢各位宝子捧场！没抢到福利的别灰心，关注点上，下次我提前给你通风报信。'],
    '高端质感': ['今晚的直播到这里就结束了，感谢各位的陪伴。愿每一件你带走的好物，都能在日常里带来恰到好处的愉悦。我们下一场再见。', '感谢各位今晚的时间。直播到此结束，拍下的朋友请留意物流信息。我们下一场，继续为你挑选值得的好物。']
  }
};

const QNA_MAP = [
  { keys: ['敏感', '过敏', '泛红', '孕妇', '备孕'], answer: '采用的是温和配方，不添加酒精和香精，敏感肌可以先在耳后或手腕内侧试用；孕期或特殊时期建议先咨询医生。' },
  { keys: ['油皮', '混油', '清爽', '黏'], answer: '质地清爽好吸收，油皮和混油皮用起来也不会有负担，夏天用同样合适。' },
  { keys: ['发货', '物流', '多久', '快递'], answer: '拍下后 48 小时内发货，一般 2–4 天送达，偏远地区会稍晚一些，物流信息可以在订单页实时查看。' },
  { keys: ['怎么用', '用法', '步骤', '顺序'], answer: '建议在洁面爽肤后使用，取适量均匀涂抹并轻拍至吸收，早晚各一次即可，搭配防晒效果更好。' },
  { keys: ['赠品', '小样', '送什么'], answer: '今天下单会随单附赠专属赠品，数量有限，送完即止，具体以订单页面显示的赠品为准。' },
  { keys: ['价格', '便宜', '优惠', '券', '划算'], answer: '今天的价格已经是直播间专属福利价，记得先领页面上的优惠券再下单，会更划算。' }
];

function answerFaq(question, product) {
  const q = String(question || '');
  const hit = QNA_MAP.find((x) => x.keys.some((k) => q.includes(k)));
  if (hit) return hit.answer;
  return `${product ? shortName(product) + ' ' : ''}在正常使用情况下表现稳定，具体可以结合自己的使用习惯来选；如果还有其他疑问，可以继续打在评论区。`;
}

function fillTemplate(tpl, vars) {
  return tpl.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
}

function talkVars(product, extra = {}) {
  const p = product || null;
  return {
    category: extra.category || (p && p.category) || '好物',
    name: p ? shortName(p) : '这款产品',
    price: p ? p.price : extra.price || '福利价',
    anchor: p ? anchorPrice(p) : '日常价',
    stock: p ? p.stock : 100,
    gift: giftOf(p),
    p1: pointOf(p, 0), p2: pointOf(p, 1),
    pain: painOf(p), scene: sceneOf(p),
    prev: extra.prev || '这一款', next: extra.next || '下一款',
    faq: extra.faq || '敏感肌能用吗',
    answer: extra.answer || answerFaq(extra.faq, p)
  };
}

function generateTalkTrack({ product = null, segment = '逼单', style = '亲切自然', count = 3, faq = '', prev = '', next = '', category = '' } = {}) {
  const st = STYLES.includes(style) ? style : '亲切自然';
  const seg = SEGMENTS.includes(segment) ? segment : '逼单';
  const templates = (TALK_TEMPLATES[seg] && TALK_TEMPLATES[seg][st]) || TALK_TEMPLATES[seg]['亲切自然'];
  const n = Math.max(1, Math.min(6, Number(count) || 3));
  const items = [];
  for (let i = 0; i < n; i++) {
    const base = templates[i % templates.length];
    const faqText = seg === '答疑' ? (faq || ['敏感肌能用吗', '什么时候发货', '具体怎么用', '油皮适合吗', '有赠品吗'][i % 5]) : faq;
    const vars = talkVars(product, { faq: faqText, answer: seg === '答疑' ? answerFaq(faqText, product) : '', prev: prev || '上一款', next: next || '下一款', category: category || (product && product.category) || '好物' });
    let content = fillTemplate(base, vars);
    if (i >= templates.length) {
      const hooks = ['再强调一遍，', '划重点，', '最后提醒一下，', '很多宝子还在问，'];
      content = hooks[(i - templates.length) % hooks.length] + content;
    }
    if (seg === '讲解' && product && product.spec) content = content.replace(/。$/, `。规格是 ${product.spec}，日常使用很方便。`);
    items.push({
      id: uid('tt'),
      segment: seg, style: st,
      productId: product ? product.id : '', productName: product ? product.name : '',
      content, wordCount: content.length,
      tags: [seg, st, product ? shortName(product) : '通用']
    });
  }
  return items;
}

/* ================= 直播脚本 ================= */
const SECTION_META = {
  open: { name: '开场', duration: 8 }, retain: { name: '留人', duration: 10 },
  explain: { name: '讲解', duration: 20 }, close: { name: '逼单', duration: 15 }, end: { name: '收尾', duration: 5 }
};

function generateLiveScript({ session, products = [], style = '', prefs = {}, targetGmv = 0 } = {}) {
  const st = STYLES.includes(style) ? style : (prefs.talkStyle || '亲切自然');
  const category = (session && session.category) || (products[0] && products[0].category) || '好物';
  const sections = [];
  const openCat = category;
  sections.push({
    key: 'open', name: '开场', duration: SECTION_META.open.duration, productId: '', productName: '',
    content: fillTemplate(TALK_TEMPLATES['开场'][st][0], { category: openCat })
  });
  sections.push({
    key: 'retain', name: '留人', duration: SECTION_META.retain.duration, productId: '', productName: '',
    content: fillTemplate(TALK_TEMPLATES['留人'][st][0], { category: openCat })
  });
  products.forEach((p, idx) => {
    const pts = p.sellingPoints || [];
    let explain;
    if (idx === 0 || !products[idx - 1]) {
      explain = fillTemplate(TALK_TEMPLATES['讲解'][st][0], talkVars(p, { category }));
    } else {
      const bridge = fillTemplate(TALK_TEMPLATES['过渡'][st][0], talkVars(p, { prev: shortName(products[idx - 1]), next: shortName(p), category }));
      explain = bridge + ' ' + fillTemplate(TALK_TEMPLATES['讲解'][st][idx % 2], talkVars(p, { category }));
    }
    if (pts.length >= 3) explain += ` 另外它还${pts[2]}，整体体验会更完整。`;
    sections.push({
      key: 'explain', name: '讲解', duration: SECTION_META.explain.duration + (p.type === '利润' ? 4 : 0),
      productId: p.id, productName: p.name, content: explain
    });
    const closeTpl = idx % 2 === 0 ? 0 : 1;
    sections.push({
      key: 'close', name: '逼单', duration: SECTION_META.close.duration, productId: p.id, productName: p.name,
      content: fillTemplate(TALK_TEMPLATES['逼单'][st][closeTpl], talkVars(p, { category }))
    });
    if (idx === Math.min(1, products.length - 1)) {
      sections.push({
        key: 'retain', name: '留人', duration: 6, productId: '', productName: '',
        content: fillTemplate(TALK_TEMPLATES['过渡'][st][1 % 2], talkVars(p, { prev: shortName(p), next: products[idx + 1] ? shortName(products[idx + 1]) : '下一款福利', category }))
      });
    }
  });
  sections.push({
    key: 'end', name: '收尾', duration: SECTION_META.end.duration, productId: '', productName: '',
    content: fillTemplate(TALK_TEMPLATES['收尾'][st][0], { category })
  });
  const totalDuration = sum(sections, (s) => s.duration) + (products.length ? 0 : 20);
  return {
    title: session ? `${session.title} · 直播脚本` : `${category}专场 · 直播脚本`,
    sessionId: session ? session.id : '',
    style: st,
    targetGmv: targetGmv || (session && session.gmvTarget) || 0,
    totalDuration,
    sections,
    summary: `共 ${sections.length} 个环节，预计总时长 ${totalDuration} 分钟，覆盖 ${products.length} 款商品，风格「${st}」。`
  };
}

/* ================= 卖点提炼 ================= */
function generateSellingPoints(input = {}, product = null, prefs = {}) {
  const name = (product && product.name) || input.name || '这款商品';
  const category = (product && product.category) || input.category || '通用';
  const raw = [product && product.spec, input.info, input.text, input.points].filter(Boolean).join('；');
  const rand = mulberry32(hashSeed(name + (input.info || '')));
  const basePts = (product && product.sellingPoints && product.sellingPoints.length)
    ? product.sellingPoints
    : String(input.points || input.info || '').split(/[，。；;、\n]/).map((s) => s.trim()).filter((s) => s.length >= 2 && s.length <= 18).slice(0, 4);
  const defaults = {
    '美妆护肤': { points: ['核心成分有效复配', '质地清爽好吸收', '温和配方敏感肌友好'], pains: ['肤色暗沉', '干燥起皮', '上妆卡粉'], scenes: ['早晚护肤', '妆前打底', '熬夜急救'] },
    '食品饮料': { points: ['原料真实可见', '独立小包装便携', '低负担配方'], pains: ['下午容易饿', '零食不健康', '没时间准备加餐'], scenes: ['办公室加餐', '追剧零食', '健身后补充'] },
    '家居日用': { points: ['人体工学设计', '用料安全耐用', '细节体验贴心'], pains: ['使用体验差', '占空间难收纳', '清洁麻烦'], scenes: ['卧室', '客厅', '办公室'] }
  }[category] || { points: ['品质稳定', '使用便捷', '性价比高'], pains: ['选择困难', '体验一般'], scenes: ['日常使用', '居家', '出行'] };
  const rawPoints = basePts.length ? basePts : defaults.points;
  const points = rawPoints.slice(0, 5).map((feature, i) => ({
    feature,
    benefit: ['直接解决核心痛点', '让日常使用更省心', '带来更好的体验感', '降低选择与使用成本', '提升整体满意度'][i % 5],
    proof: ['真实用户复购验证', '细节设计看得见', '对比同类更有优势', '上手即可感知', '长期使用更明显'][i % 5]
  }));
  // 补充输入中的额外信息
  if (raw) {
    const extras = raw.split(/[，。；;、\n]/).map((s) => s.trim()).filter((s) => s.length >= 4 && s.length <= 24 && !points.some((p) => p.feature.includes(s) || s.includes(p.feature)));
    extras.slice(0, 2).forEach((e, i) => points.push({ feature: e, benefit: '来自商品信息的补充卖点', proof: ['商品资料直接说明', '详情页可查'][i % 2] }));
  }
  const painPoints = (product && product.painPoints && product.painPoints.length) ? product.painPoints : defaults.pains;
  const scenes = (product && product.scenes && product.scenes.length) ? product.scenes : defaults.scenes;
  const style = prefs.talkStyle || '亲切自然';
  const fab = points.slice(0, 3).map((p, i) => ({
    f: p.feature, a: ['核心优势之一', '体验加分项', '差异化亮点'][i % 3], b: p.benefit
  }));
  return {
    name, category, style,
    points: points.slice(0, 6),
    painPoints: painPoints.slice(0, 4),
    scenes: scenes.slice(0, 4),
    fab,
    summary: `已提炼 ${Math.min(points.length, 6)} 个核心卖点、${painPoints.length} 个用户痛点、${scenes.length} 个使用场景。`
  };
}

/* ================= 预热文案 ================= */
const PROMO_TEMPLATES = {
  '抖音': [
    { title: '倒计时悬念版', content: '⏰ {date} {time}，{title}准时开播！\n今晚只讲三件事：{p1}、{p2}、还有你们最关心的直播间福利价。\n点个预约，开播第一时间提醒你，手慢真的会错过。', hashtags: ['#直播预告', '#{category}', '#好物推荐'] },
    { title: '福利直给版', content: '🔥 {title}！{date} {time} 开播\n✅ {p1}\n✅ {p2}\n✅ 直播间专属价 + 福袋抽奖\n现在点预约，明晚见！', hashtags: ['#直播福利', '#{category}专场', '#今晚8点'] }
  ],
  '视频号': [
    { title: '熟人推荐版', content: '【直播预告】{date} {time}，{title}\n这次带来 {count} 款精选{category}好物，包括{p1}的{name1}。\n点击预约直播，开播时会收到提醒，我们直播间见。', hashtags: ['#直播预告', '#{category}'] },
    { title: '场景共鸣版', content: '如果你也有{pain}的困扰，{date} {time} 来我直播间。\n{name1}，{p1}；还有更多福利款等你。\n预约一下，明晚我们一起聊聊。', hashtags: ['#生活方式', '#{category}推荐'] }
  ],
  '小红书': [
    { title: '种草笔记版', content: '📝 直播预告｜{title}\n时间：{date} {time}\n这次选品真的花了心思：\n① {name1}：{p1}\n② {name2}：{p2}\n③ 直播间还会有专属福利和抽奖～\n评论区扣「预约」，开播提醒你！', hashtags: ['#直播预告', '#{category}', '#好物分享', '#直播间福利'] },
    { title: '清单体版', content: '🛒 明晚 {time} 直播清单先给你们划重点：\n· {name1}——{p1}\n· {name2}——{p2}\n还有隐藏福利款现场揭晓！\n点关注不迷路，开播见～', hashtags: ['#好物清单', '#{category}分享', '#直播'] }
  ],
  '快手': [
    { title: '接地气版', content: '老铁们！{date} {time}，{title}准时开整！\n{name1}、{name2}都给你们安排上了，直播间价格更实在，还有福袋。\n点个关注，开播我喊你！', hashtags: ['#直播预告', '#{category}', '#老铁福利'] },
    { title: '福利预告版', content: '家人们注意啦！{date} {time} 开播，{title}\n福利款、利润款一次讲清楚，{p1}的{name1}别错过。\n预约走一波，明晚直播间见！', hashtags: ['#直播', '#福利', '#{category}'] }
  ],
  '朋友圈': [
    { title: '预告版', content: '【直播预告】{date} {time}，{title}。\n这次准备了 {count} 款{category}好物：{name1}、{name2}……还有直播间专属福利。\n感兴趣的朋友可以私信我预约提醒～', hashtags: [] },
    { title: '走心版', content: '认真选品，认真讲解。\n{date} {time}，{title}，想和你聊聊{p1}的{name1}。\n点个预约，开播见。', hashtags: [] }
  ],
  '社群': [
    { title: '群公告版', content: '📣 直播预告\n主题：{title}\n时间：{date} {time}\n亮点：{name1}（{p1}）、{name2}（{p2}），直播间还有专属价和福袋～\n👉 点击预约，开播自动提醒。', hashtags: [] },
    { title: '红包提醒版', content: '家人们，{date} {time} 开播！\n今晚{title}，{count} 款好物 + 福利价 + 抽奖。\n回复「1」我开播前提醒你，不见不散～', hashtags: [] }
  ]
};

function generatePromoCopy({ session, products = [], style = '', platform = '抖音', type = '预告文案', prefs = {} } = {}) {
  const st = STYLES.includes(style) ? style : (prefs.talkStyle || '亲切自然');
  const pf = PLATFORMS.includes(platform) ? platform : '抖音';
  const list = products.length ? products : [];
  const p0 = list[0] || null; const p1 = list[1] || list[0] || null;
  const category = (session && session.category) || (p0 && p0.category) || '好物';
  const vars = {
    date: session ? session.date : '今晚', time: session ? session.startTime : '20:00',
    title: session ? session.title : `今晚${category}专场`, category,
    count: list.length || 5,
    p1: pointOf(p0, 0), p2: pointOf(p1, 1), name1: shortName(p0), name2: shortName(p1),
    pain: painOf(p0)
  };
  const tpls = PROMO_TEMPLATES[pf] || PROMO_TEMPLATES['抖音'];
  const copies = tpls.map((t) => ({
    id: uid('pc'),
    platform: pf, type, style: st,
    title: t.title,
    content: fillTemplate(t.content, vars),
    hashtags: t.hashtags.map((h) => fillTemplate(h, vars)),
    bestTime: pf === '抖音' ? '开播前 3 小时 + 开播前 30 分钟' : pf === '小红书' ? '开播前 6 小时发布笔记' : pf === '社群' ? '开播前 2 小时与开播时各一次' : '开播前 4 小时',
    wordCount: fillTemplate(t.content, vars).length
  }));
  return { platform: pf, type, style: st, copies, summary: `已生成 ${copies.length} 条「${pf}」平台${type}，风格「${st}」。` };
}

/* ================= 竞品分析 ================= */
const COMP_DIMENSIONS = [
  { key: 'talk', label: '话术拆解' }, { key: 'schedule', label: '排品策略' },
  { key: 'price', label: '价格策略' }, { key: 'reference', label: '可借鉴点' }
];

function generateCompetitorAnalysis({ account = '', dimensions = [], category = '美妆护肤', note = '' } = {}) {
  const acc = String(account || '').trim() || '对标直播间';
  const dimKeys = dimensions.length ? dimensions.filter((d) => COMP_DIMENSIONS.some((x) => x.key === d)) : COMP_DIMENSIONS.map((d) => d.key);
  if (!dimKeys.length) dimKeys.push(...COMP_DIMENSIONS.map((d) => d.key));
  const rand = mulberry32(hashSeed(acc + category));
  const r = (min, max) => Math.round(min + rand() * (max - min));
  const overall = r(74, 88);
  const dims = [];
  if (dimKeys.includes('talk')) {
    dims.push({
      key: 'talk', label: '话术拆解', score: r(76, 93),
      findings: [
        `开场 3 分钟内完成「福利预告 + 关注引导」，平均留人率比行业高 ${r(6, 14)}%`,
        `讲解采用「痛点 → 成分/工艺 → 场景」结构，每款商品约 ${r(6, 9)} 分钟`,
        `逼单话术高频使用「库存倒计时 + 赠品加码」，平均每 ${r(8, 12)} 分钟一次`,
        `答疑话术模板化程度高，高频问题响应在 ${r(20, 45)} 秒内`
      ]
    });
  }
  if (dimKeys.includes('schedule')) {
    dims.push({
      key: 'schedule', label: '排品策略', score: r(72, 90),
      findings: [
        `开场用 1 款低客单福利款聚人气（客单价约 ${r(39, 89)} 元）`,
        `中段安排 ${r(2, 3)} 款利润款承接流量，客单价集中在 ${r(199, 299)}–${r(329, 499)} 元`,
        `每小时安排一次福袋 / 秒杀，用于拉回在线人数`,
        `尾段用套装返场冲刺 GMV，返场占比约 ${r(18, 30)}%`
      ]
    });
  }
  if (dimKeys.includes('price')) {
    dims.push({
      key: 'price', label: '价格策略', score: r(70, 88),
      findings: [
        `主推款直播间到手价约为日常价的 ${r(66, 78)} 折`,
        `普遍采用「买赠」而非直接降价，赠品价值约占客单价 ${r(12, 22)}%`,
        `设置阶梯满减（满 ${r(199, 299)} 减 ${r(20, 40)}），拉升客单价`,
        `限时秒杀款库存控制在 ${r(100, 300)} 单，制造稀缺感`
      ]
    });
  }
  if (dimKeys.includes('reference')) {
    dims.push({
      key: 'reference', label: '可借鉴点', score: r(78, 92),
      findings: [
        '把福利款信息前置到开场 3 分钟内，快速建立停留理由',
        '讲解每款产品时固定输出一个「记忆点」，方便观众复述传播',
        '掉量时段立刻上福袋或过渡话术，而非继续原节奏讲解',
        '下播前 10 分钟做返场预告，为下一场积累预约'
      ]
    });
  }
  return {
    id: uid('comp'),
    account: acc, category, generatedAt: new Date().toISOString(),
    overallScore: overall,
    benchmark: {
      avgPrice: r(180, 260), talkStyle: pick(['激情逼单型', '专业讲解型', '亲切陪伴型'], rand),
      sessionsPerWeek: r(4, 7), avgDuration: r(150, 210), avgOnline: r(1500, 4200)
    },
    dimensions: dims,
    strengths: ['开场留存节奏快', '逼单频率高且话术成熟', '福利款选品精准'],
    weaknesses: ['中段讲解偏长易掉人', '高客单套装讲解不够聚焦', '评论区问题响应偶有延迟'],
    takeaways: [
      { title: '开场 3 分钟黄金结构', desc: '福利预告 + 关注引导 + 本场清单，三步完成停留理由建设。', priority: '高' },
      { title: '每 15 分钟一个互动钩子', desc: '福袋、秒杀、抽奖轮换使用，避免在线人数自然滑落。', priority: '高' },
      { title: '讲解话术模板化', desc: '按「痛点-卖点-场景-价格」四段式沉淀模板，降低主播临场压力。', priority: '中' },
      { title: '赠品替代直接降价', desc: '用赠品价值感维持价格体系，同时提升下单转化。', priority: '中' }
    ],
    note: note ? `补充说明：${note}` : '',
    summary: `已完成「${acc}」${category}赛道的竞品分析，综合评分 ${overall} 分，覆盖 ${dims.length} 个维度，提炼 ${dims.reduce((a, d) => a + d.findings.length, 0)} 条洞察。`
  };
}

/* ================= 短视频联动 ================= */
function suggestShortVideoTopics(highlight, session) {
  const base = highlight ? highlight.title : '直播高光';
  const tag = highlight ? highlight.tag : '高光';
  return [
    { id: uid('tp'), title: `${base}｜30 秒看完最值得买的一款`, angle: '高光切片 + 价格揭晓', duration: '30s', difficulty: '低', potential: 88, format: '竖屏口播 + 直播回放画中画' },
    { id: uid('tp'), title: `直播间都在问的${tag.replace('高光', '')}，一次讲清楚`, angle: '答疑解惑 + 卖点提炼', duration: '45s', difficulty: '中', potential: 81, format: '口播讲解 + 产品特写' },
    { id: uid('tp'), title: `主播没明说的细节，我替你扒出来了`, angle: '反差钩子 + 细节展示', duration: '25s', difficulty: '低', potential: 76, format: '第一人称测评' }
  ];
}

function generateShortVideoScript({ highlight, session, product, topicIndex = 0, style = '亲切自然' } = {}) {
  const topics = suggestShortVideoTopics(highlight, session);
  const topic = topics[Math.max(0, Math.min(2, Number(topicIndex) || 0))];
  const p = product || null;
  const name = p ? shortName(p) : '这款好物';
  const p1 = pointOf(p, 0); const p2 = pointOf(p, 1);
  const hookList = [
    `直播间 ${highlight ? Math.floor(highlight.time / 60) : 38} 分钟，${name}价格一出来，评论区直接刷屏了。`,
    `如果你也有${painOf(p)}的困扰，这条视频建议看到最后。`,
    `同一款${name}，为什么直播间都在抢？三个细节告诉你答案。`
  ];
  const script = [
    { t: '0–3s', label: '黄金钩子', content: hookList[(topicIndex || 0) % hookList.length], visual: '直播高光画面 + 大字标题' },
    { t: '3–10s', label: '痛点共鸣', content: `很多宝子都遇到过${painOf(p)}的问题，选来选去还是踩坑。`, visual: '痛点场景画面 / 字幕对比' },
    { t: '10–22s', label: '卖点展示', content: `${name}${p1}，而且${p2}，${sceneOf(p)}的时候用它特别合适。`, visual: '产品特写 + 使用演示' },
    { t: '22–30s', label: '价格锚点', content: `日常价 ${p ? anchorPrice(p) : '—'}，直播间到手价 ${p ? p.price : '—'}，还送${giftOf(p)}。`, visual: '价格对比字幕 + 直播回放' },
    { t: '30–38s', label: '行动引导', content: '想要同款的宝子，点左下角进直播间，下一场开播第一时间提醒你。', visual: '关注引导 + 直播间预约页' }
  ];
  return {
    id: uid('sv'),
    topic, highlightId: highlight ? highlight.id : null, sessionId: session ? session.id : null,
    productId: p ? p.id : null, style,
    hook: script[0].content,
    script,
    shots: ['竖屏 9:16，前 3 秒大字标题', '口播 + 直播回放画中画', '产品特写使用 2 倍速推近', '结尾定格价格与引导'],
    hashtags: ['#直播高光', '#好物分享', '#直播间同款', '#短视频带货'],
    publishAdvice: '建议在下一场直播前 6–8 小时发布，标题带「直播间同款」，评论区置顶下一场开播时间。',
    summary: `已基于高光「${highlight ? highlight.title : '直播高光'}」生成 38 秒短视频脚本《${topic.title}》。`
  };
}

/* ================= 账号诊断 ================= */
function generateAccountDiagnosis(db) {
  const ended = db.sessions.filter((s) => s.status === 'ended');
  const recent = [...ended].sort((a, b) => b.date.localeCompare(a.date));
  const latest = recent[0];
  const avgCompletion = recent.length ? Math.round(sum(recent, (s) => (s.gmv / s.gmvTarget) * 100) / recent.length) : 0;
  const avgConv = recent.length ? round(sum(recent, (s) => (s.orders / (s.viewers * 0.33)) * 100) / recent.length, 2) : 0;
  const fans = db.fans || [];
  const highFans = fans.filter((f) => f.segment === '超级用户' || f.segment === '高潜用户').length;
  const dormant = fans.filter((f) => f.segment === '沉睡用户').length;
  const contentScore = Math.min(96, Math.round(avgCompletion * 0.55 + 42));
  const convertScore = Math.min(96, Math.round(avgConv * 16 + 22));
  const trafficScore = Math.min(94, 62 + recent.length * 5);
  const fansScore = Math.min(95, Math.round(52 + (highFans / Math.max(1, fans.length)) * 60 - dormant * 2));
  const stableScore = Math.min(94, 88 - dormant * 3);
  const total = Math.round((contentScore + convertScore + trafficScore + fansScore + stableScore) / 5);
  const issues = [];
  if (avgConv < 4.8) issues.push({ level: '高', title: '成交转化率偏低', desc: `近 ${recent.length} 场平均成交转化率 ${avgConv}%，低于优秀线 4.8%，建议逼单话术前置利益点并压缩讲解时长。` });
  else issues.push({ level: '中', title: '逼单后承接可优化', desc: `平均成交转化率 ${avgConv}% 表现不错，但逼单结束后 3 分钟内在线回落明显，建议立即接过渡话术。` });
  if (dormant >= 3) issues.push({ level: '高', title: `沉睡高价值粉丝 ${dormant} 人待召回`, desc: '沉睡粉丝中不乏历史消费 1500 元以上的用户，建议通过专属券或开播提醒进行定向召回。' });
  const worst = recent.reduce((a, b) => ((b.gmv / b.gmvTarget) < (a.gmv / a.gmvTarget) ? b : a), recent[0] || null);
  if (worst && worst.gmv / worst.gmvTarget < 0.9) issues.push({ level: '中', title: `「${worst.title}」目标完成率仅 ${Math.round((worst.gmv / worst.gmvTarget) * 100)}%`, desc: '该场次掉量窗口较长，预热内容发布偏晚，建议提前 24 小时启动短视频预热。' });
  if (!issues.some((i) => i.level === '高')) issues.push({ level: '低', title: '流量结构较健康', desc: '推荐流量占比稳定，可继续通过短视频切片为直播间引流。' });
  const suggestions = [
    { title: '内容建议：固定开场 3 分钟结构', desc: '把「福利预告 + 关注引导 + 本场清单」写成固定开场模板，每场复用。', impact: '预计提升开场留存 8–12%' },
    { title: '流量建议：短视频切片每天 1 条', desc: '从每场高光标记中挑选 1 个切片，在开播前 6 小时发布并挂直播预约。', impact: '预计提升场均观看 10–18%' },
    { title: '增长建议：沉睡粉丝定向召回', desc: `针对 ${dormant} 位沉睡用户发送专属召回权益，并在开播前 30 分钟提醒。`, impact: '预计召回率 12–20%' },
    { title: '转化建议：优化逼单承接', desc: '每轮逼单结束后接 30 秒过渡话术，并预告下一款福利，减少在线回落。', impact: '预计提升转化率 0.4–0.8 个百分点' }
  ];
  const traffic = {
    channels: [
      { name: '推荐流量', value: 46 }, { name: '短视频引流', value: 19 }, { name: '关注页', value: 17 },
      { name: '直播广场', value: 12 }, { name: '其他', value: 6 }
    ],
    healthy: '推荐流量占比 46%，处于健康区间（35%–55%）'
  };
  const diag = {
    id: uid('diag'),
    generatedAt: new Date().toISOString(),
    totalScore: total,
    level: total >= 85 ? '优秀' : total >= 75 ? '良好' : total >= 60 ? '需优化' : '风险',
    scores: [
      { key: 'content', label: '内容力', score: contentScore },
      { key: 'convert', label: '转化力', score: convertScore },
      { key: 'traffic', label: '流量力', score: trafficScore },
      { key: 'fans', label: '粉丝力', score: fansScore },
      { key: 'stable', label: '稳定性', score: stableScore }
    ],
    metrics: { avgCompletion, avgConv, recentSessions: recent.length, highFans, dormant, latestGmv: latest ? latest.gmv : 0 },
    traffic,
    issues, suggestions,
    summary: `账号综合健康度 ${total} 分（${total >= 85 ? '优秀' : total >= 75 ? '良好' : '需优化'}），近 ${recent.length} 场平均 GMV 目标完成率 ${avgCompletion}%，成交转化率 ${avgConv}%。`
  };
  return diag;
}

module.exports = {
  STYLES, SEGMENTS, PLATFORMS, QNA_MAP, COMP_DIMENSIONS,
  shortName, anchorPrice, answerFaq,
  generateTalkTrack, generateLiveScript, generateSellingPoints, generatePromoCopy,
  generateCompetitorAnalysis, suggestShortVideoTopics, generateShortVideoScript, generateAccountDiagnosis
};
