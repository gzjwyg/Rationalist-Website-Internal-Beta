// Everything 鼠鼠 says on this site: her script pack for the shared assistant <companion-dock>
// (gzjwyg/shared-account companion/). Written by hand; nothing is generated at runtime and no
// model is called. To add or rewrite lines, follow docs/GUIDE.md.
//
// Voice: brief, warm, a little playful. 鼠鼠 invites and never pushes: no guilt, no streaks, no
// "你还没……". She speaks only when asked, apart from one greeting on the very first visit.
// Numbers are never written into lines: they come from api/progression.yaml (RULES).

import { SIGN_IN } from '../config.ts';
import { LEVELS } from './progression.ts';

export const GREETING = {
  /** The only line 鼠鼠 says without being asked, once, on the very first visit. */
  first: '你好，我是鼠鼠，平时就在这个角落做实验。要不要花一分钟到处看看？随时可以停下。',
  morning: '早上好。想找点什么读？',
  afternoon: '又见面啦。有什么想了解的？',
  evening: '晚上好。慢慢读，这里没有什么是着急的。',
  late: '这么晚还在读？需要的话我在这儿。',
  awake: '我醒啦。有什么可以帮你？',
};

export interface TourStep {
  /** Where the step happens. */
  path: string;
  /** What to light up: a nav link's href, or 'me' for the level chip in the header. */
  spot: string;
  title: string;
  body: string;
}

export const TOUR: TourStep[] = [
  {
    path: '/library/',
    spot: '/library/',
    title: '文库',
    body: '这里是精选的理性主义与 AI 安全译文。每篇都标着难度，和你的能力比一比，会告诉你“对你轻松”还是“有点挑战”。挑一篇轻松的读读看？',
  },
  {
    path: '/guides/',
    spot: '/guides/',
    title: '阅读指南',
    body: '不知道从哪读起，就从一条指南开始。它像一条任务线：按顺序读，进度会一直记着，有的还带前测和后测，能看出读完有没有变化。',
  },
  {
    path: '/ask/',
    spot: '/ask/',
    title: '问答',
    body: '读到不懂的地方可以来这里问。回答由 AI 生成，会标出来，并附上出处。设好你读到哪一章，就不会被剧透。',
  },
  {
    path: '/train/',
    spot: '/train/',
    title: '训练场',
    body: '读过不等于学会。这里的小练习能测一测你的校准和推理，看看读到的东西有没有变成真本事。',
  },
  {
    path: '/me/',
    spot: 'me',
    title: '我的进度',
    body: SIGN_IN ? '读完一篇、做一道练习都会得到经验，攒够了就升级，解锁评论这些功能。阅读本身永远免费，不需要任何等级。' : '读完一篇、做一道练习都会得到经验。在这里可以看你的通行证、阅读记录和练习成绩。',
  },
];

export const TOUR_END = '就这些。我会待在左下角，想知道某个页面是做什么的，随时点我。';

/** "这是什么页面？" by route. The first match wins, so specific routes come first. */
export const PAGES: { match: (path: string) => boolean; title: string; body: string }[] = [
  {
    match: (p) => p === '/',
    title: '首页',
    body: '这里有最近更新和你读到一半的文章。不知道读什么，就从“继续阅读”或者一条阅读指南开始。',
  },
  {
    match: (p) => /^\/(library|fiction)\/.+\/$/.test(p) || /^\/podcasts\/[^/]+\/[^/]+\/$/.test(p),
    title: '阅读页',
    body: SIGN_IN ? '读到九成以上、并且真的在读，这一篇就会结算经验。点段落右边的“⋯”可以复制链接、评论这一段、就这段提问或报告翻译问题。带虚线的词点开就有术语解释。' : '读到九成以上、并且真的在读，这一篇就会结算经验。点段落右边的“⋯”可以复制链接、就这段提问或报告翻译问题。带虚线的词点开就有术语解释。',
  },
  { match: (p) => p.startsWith('/library/'), title: '文库', body: '理性主义与 AI 安全文章的译文。每篇标着难度和翻译状态，点“适合我”就只看难度合适的。' },
  { match: (p) => p.startsWith('/fiction/'), title: '小说', body: '理性主义小说的译文，按章节连载。读到哪一章会记下来，问答也会按这个进度避免剧透。' },
  { match: (p) => p.startsWith('/podcasts/'), title: '播客', body: '相关播客的中文文字稿，可以边听边看。' },
  { match: (p) => p.startsWith('/ask/'), title: '问答', body: '用中文提问，AI 从英文原著、讨论和文库里找资料回答，每个说法都附出处。回答是 AI 生成的，拿不准的地方请点出处核对。' },
  { match: (p) => p.startsWith('/train/'), title: '训练场', body: SIGN_IN ? '每项能力有两个数：“熟练”来自读过的文章，“实测”来自真实的练习和考核。两个数差得多，说明读了还没练到。' : '每项能力有两个数：“熟练”来自读过的文章，“实测”来自你做过的练习。' },
  { match: (p) => p.startsWith('/guides/'), title: '阅读指南', body: '按主题排好的阅读路线。照着读，进度会记下来；带前测和后测的指南能看出读完前后的变化。' },
  { match: (p) => p.startsWith('/directory/'), title: '译文索引', body: '别处已有的中文译本都列在这里，方便你找到，也免得大家重复翻译。' },
  { match: (p) => p.startsWith('/glossary/'), title: '术语表', body: '站里统一使用的术语译法。标着“待定”的译法还没经团队确认。' },
  { match: (p) => p.startsWith('/search/'), title: '搜索', body: '可以搜文章、小说、播客和术语。' },
  { match: (p) => p.startsWith('/feed/'), title: '刷卡片', body: '文章、小说、术语和小测验，一屏一张。点开感兴趣的就能接着读。' },
  { match: (p) => p.startsWith('/me/'), title: '我的进度', body: SIGN_IN ? '你的经验、等级、研究员通行证和徽章都在这里。没登录时进度存在这个浏览器里，登录后会合并到账号。' : '你的经验、等级、研究员通行证和徽章都在这里。进度保存在这个浏览器里。' },
  ...(SIGN_IN ? [
    { match: (p: string) => p.startsWith('/exams/'), title: '考核', body: '升到更高等级需要通过一次简短的考核。题目都来自站里讲过的内容，答完会告诉你每题的讲解在哪一段。' },
    { match: (p: string) => p.startsWith('/requests/'), title: '翻译请求', body: '想读的文章还没有中文？在这里填上原文链接，去 Nobody 提议成文库项目，大家用社区积分支持；筹满后由经过认证的成员或团队翻译，发布时会署上提议人、译者和支持者。' },
  ] : []),
  { match: (p) => p.startsWith('/about/'), title: '关于本站', body: '本站是做什么的、译文状态怎么看、问答怎么工作、你的数据怎么处理，都写在这里。' },
];

export const PAGE_UNKNOWN = { title: '这个页面', body: '这一页我还不太熟。可以点下面的“对这个页面有建议”告诉团队它哪里让你困惑。' };

const commentLevel = LEVELS.find((l) => l.unlocks.includes('comment')) ?? LEVELS[1];
const firstExamLevel = LEVELS.find((l) => l.exam) ?? LEVELS[LEVELS.length - 1];

export const FAQ: { q: string; a: string; link?: { href: string; label: string } }[] = [
  {
    q: '经验是怎么来的？',
    a: '读完一篇（读到九成以上，并且真的在读）、每天第一次来、在训练场完成练习、在实验室回答校准题，都能得到经验。每一项给多少，“我的进度”页底下都列着。',
    link: { href: '/me/', label: '看我的进度' },
  },
  ...(SIGN_IN ? [
    {
      q: '为什么我还不能评论？',
      a: `评论需要登录，并达到 L${commentLevel.level} ${commentLevel.zh}。读一两篇文章就差不多了。阅读本身不需要任何等级。`,
    },
    {
      q: '考核是什么？',
      a: `从 L${firstExamLevel.level} 起，升级需要通过一次简短的考核。题目都来自站里讲过的内容，没通过也没关系，过一阵可以再试。`,
    },
  ] : []),
  {
    q: '这篇是 AI 翻译的吗？',
    a: '每篇开头都标着翻译状态：“机翻草稿”由 AI 翻译、还没人工校对；“已校对”是 AI 初译后由人逐段对照原文校对；“已精修”还经过润色。在标签上停一下就能看到说明。',
  },
  {
    q: '发现翻译有错怎么办？',
    a: '点段落右边的“⋯”，选“报告问题”；也可以在文末点“报告整篇问题”。' + (SIGN_IN ? '被团队采纳的报告会给你加经验。' : ''),
  },
  ...(SIGN_IN ? [
    {
      q: '不登录，进度会丢吗？',
      a: '不会。没有账号时，进度存在这个浏览器里；登录后会合并到账号，换设备也能看到。只是清除浏览器数据会把本地进度一起清掉。',
    },
    {
      q: '积分是什么？',
      a: '积分是 Nobody 和文库共用的社区积分，每季清零。登录后在文库阅读、练习得到经验时会同时记入积分（每天有上限），被采纳的纠错另有积分。积分用来支持翻译请求等社区项目；经验和等级只在文库，不受影响。',
      link: { href: '/requests/', label: '看看翻译请求' },
    },
    {
      q: '鼠鼠的衣服从哪来？',
      a: '在这里升级、或者你支持的翻译发布时，鼠鼠会得到新的小物件；在 Nobody 的赛季商店也能换到。它们属于你的账号，在两个站都能穿：点鼠鼠，打开“衣橱”就能换上。',
    },
  ] : []),
  {
    q: '难度星级是什么意思？',
    a: '星级表示文章本身有多难，旁边的“对你轻松”“正适合你”是和你各项能力比较的结果。在星星上停一下，能看到估算依据。',
  },
];

/** One hint per visit, from facts the browser already has. Say what is waiting, never what the
 *  reader failed to do. */
export const HINTS = {
  exam: (level: number, title: string) => ({ text: `经验已经够 L${level} ${title} 了，可以去看看升级考核。`, label: '看看考核' }),
  resume: (title: string) => ({ text: `《${title}》读到一半，要不要接着读？`, label: '继续读' }),
  fresh: (n: number) => ({ text: `你上次来过之后，有 ${n} 项新内容。`, label: '看看是什么' }),
  missions: (left: number) => ({ text: `今天的小任务还剩 ${left} 个，做不做都行。`, label: '看看任务' }),
};

export const SUGGEST = {
  prompt: '想对这个页面提什么建议？哪里不好用、缺了什么、哪里看不懂，都可以说。',
  sent: '收到了，谢谢你。团队会看到的。',
  empty: '先写点什么再发送吧。',
};

export const MENU = {
  suggest: '对这个页面有建议',
  send: '发送',
};

/** Said with the reactions the reader owns (rules/companion.yaml in shared-account). */
export const REACTIONS = {
  wave: '嗨！',
};

/** Why the wardrobe offers to sign in. */
export const SIGN_IN_REASON = '登录后，鼠鼠的衣服和小物件在理性文库和 Nobody 都能用。';
