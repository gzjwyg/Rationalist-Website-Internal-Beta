// The /lab/ experiments: shown in the gallery and as cards in the feed.

import { SIGN_IN } from '../config.ts';

export interface Experiment {
  code: string;
  href: string;
  zh: string;
  en: string;
  section: { label: string; href: string };
  preview: string;
  alt: string;
  pitch: string;
  facts: string[];
}

export const EXPERIMENTS: Experiment[] = [
  {
    code: 'EXP-01',
    href: '/lab/',
    zh: '地图不是疆域',
    en: 'THE MAP IS NOT THE TERRITORY',
    section: { label: '首页 HOME', href: '/' },
    preview: '/lab/previews/entrance.webp',
    alt: '粒子写出“贝叶斯定理”，悬浮在等高线地形上方的概念星图旁',
    pitch: '粒子从黑暗中凝聚成徽记，写出“理性文库”，再散成一张悬浮在等高线大地上方的概念星图。访客先做一道校准题，看着自己的信念曲线更新。',
    facts: ['three.js · GPU 粒子', '12 道校准题 + 信念更新曲线', '标签按重要度避让'],
  },
  {
    code: 'EXP-02',
    href: '/lab/stars/',
    zh: '星空',
    en: 'STARFIELD',
    section: { label: '小说 FICTION', href: '/fiction/' },
    preview: '/lab/previews/stars.webp',
    alt: '带暗尘带的银河旁，122 颗星连成螺旋星座，标出“下一站”',
    pitch: '从夜晚的地平线抬头，银河升起，越过黎明的行星边缘进入深空。122 颗星是 HPMOR 的 122 章，读过的章节被金线连起；长按，一个光的人形照亮群星。',
    facts: ['原生 WebGL2 · ~25 KB', '阅读进度即星座', '长按发光'],
  },
  {
    code: 'EXP-03',
    href: '/lab/archive/',
    zh: '档案馆',
    en: 'ARCHIVE',
    section: { label: '文库 LIBRARY', href: '/library/' },
    preview: '/lab/previews/archive.webp',
    alt: '玻璃档案板排成双螺旋，中间一块写着“察觉你的困惑”',
    pitch: '镜头从反光的地面升起，玻璃档案板沿双螺旋逐层亮起。每一篇文章、章节和播客都是一块档案板；点开一块，它飞到眼前，斜向“解密”擦除把磨砂玻璃变清，露出随视线倾斜的全息卡片。',
    facts: ['玻璃档案板 · 双螺旋', '开场升空 · 筛选重排螺旋', '解密擦除动画'],
  },
  {
    code: 'EXP-04',
    href: '/lab/core/',
    zh: '推理核心',
    en: 'REASONING CORE',
    section: { label: '问答 ASK', href: '/ask/' },
    preview: '/lab/previews/core.webp',
    alt: '玻璃球中的光丝核心，两颗引用卫星环绕，右侧是回答面板',
    pitch: '一团在奇异吸引子上流动的光丝。提问时它“思考”，雷达扫过由本站资料组成的证据场；每条引用从证据场脱离，锁定成环绕核心的卫星。连接真实的问答接口。',
    facts: ['真实 /api/ask 流式接口', '证据场 · 防剧透护罩', '引用卫星'],
  },
  {
    code: 'EXP-05',
    href: '/lab/comms/',
    zh: '深空通讯',
    en: 'DEEP-SPACE COMMS',
    section: { label: '播客 PODCASTS', href: '/podcasts/' },
    preview: '/lab/previews/comms.webp',
    alt: '由频谱环组成的隧道，右侧接收记录逐条解码文字稿',
    pitch: '先锁定信号：表盘转入，载波在瀑布图上搜索并锁定。随后进入一条由声音频谱环组成的隧道，每一环都是节目音频的一个瞬间；文字稿化作信号包从深处飞来，在说话的那一刻解码进接收记录。',
    facts: ['原生 WebGL2 · ~20 KB', '真实音频波形', '拖动即“倒带”隧道'],
  },
  {
    code: 'EXP-06',
    href: '/lab/pass/',
    zh: '研究员通行证',
    en: 'CLEARANCE PASS',
    section: { label: '我的进度 ME', href: '/me/' },
    preview: '/lab/previews/pass.webp',
    alt: '黑曜石与金材质的首席研究员通行证，金色扭索纹在倾斜时反光',
    pitch: SIGN_IN ? '你的研究员通行证。每升一级，卡片换一种材质：再生纸、磨砂聚合物、拉丝铝、全息玻璃，最后是黑曜石与金。等级和经验来自你真实的阅读、签到与校准；升级时卡片翻转，旧材质被扫成新材质。可以翻面看记录，一键生成分享图。'
      : '阅读、签到和校准都会增加经验。升级时，通行证从再生纸变成磨砂聚合物。翻到背面可以看本机记录，也可以把它存成图片。',
    facts: [SIGN_IN ? '五种材质着色器' : '双面通行证', '升级仪式', '1080×1440 分享图'],
  },
  {
    code: 'EXP-07',
    href: '/lab/routes/',
    zh: '航线',
    en: 'ROUTES',
    section: { label: '阅读指南 GUIDES', href: '/guides/' },
    preview: '/lab/previews/routes.webp',
    alt: '悬浮在网格地面上的全息线路图，右侧出发牌列出一号线的四个站点',
    pitch: '每份阅读指南是一条轨道线路，每篇文章是一站，几条线共用的文章就是换乘站。先按“你从哪里来”选择登车口，出发牌翻转解码出沿途各站；乘坐后镜头降到轨道高度，一站一站驶过。',
    facts: ['自动 45° 线路布局', '翻牌式出发牌', '乘坐 · 换乘动画'],
  },
  {
    code: 'EXP-08',
    href: '/lab/lexicon/',
    zh: '词典',
    en: 'LEXICON',
    section: { label: '术语表 GLOSSARY', href: '/glossary/' },
    preview: '/lab/previews/lexicon.webp',
    alt: '白色空间里立体的术语字块，红色的“知识理性”被激光测量并判定不符',
    pitch: '和其他实验相反的白色未来：一间给词语做校准的实验室。每个术语都是立在白色基座上的立体大字，按领域分区排开。搜索一个不采用的译法，它会以红色字块出现，被激光测量、判定不符、碎裂，再重组成统一的译名。',
    facts: ['白色主题 · 柔和真实阴影', '不采用译法 → 校正动画', '静态版即可当术语索引'],
  },
  {
    code: 'EXP-09',
    href: '/lab/galaxy/',
    zh: '星图',
    en: 'GALAXY',
    section: { label: '全站总览 OVERVIEW', href: '/' },
    preview: '/lab/previews/galaxy.webp',
    alt: '俯视的旋涡星系，文库、小说、播客三块发光疆域靠近星系核心，边缘是其他平台的译本',
    pitch: '把整个翻译计划画成一张银河星图：每一篇译文都是一个被殖民的恒星系，文库、小说、播客各自是一个势力，疆域随发布日期向外扩张。可以回放扩张史；HPMOR 未译的章节是外旋臂上“未勘测”的星系，其他平台的译本是星系边缘的外部文明。',
    facts: ['原生 WebGL2 · ~22 KB', '疆域边界 · 扩张回放 · 事件日志', '星系 → 星区 → 恒星系缩放'],
  },
];
