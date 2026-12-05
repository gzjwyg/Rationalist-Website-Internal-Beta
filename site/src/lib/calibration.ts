// The calibration question bank and the answer history, shared by /lab/ (the dial) and the feed's
// quiz cards. History lives in localStorage as rw:lab:calibrations (progression XP reads it).

import { dayOf } from './progression.ts';

const KEY = 'rw:lab:calibrations';

/** True/false questions with well-established answers. Each visit asks one not yet answered. */
export const QUESTIONS: { id: string; text: string; answer: boolean; note: string }[] = [
  { id: 'great-wall', text: '从太空中能用肉眼看到长城。', answer: false, note: '长城虽长但很窄，宇航员普遍表示在近地轨道上肉眼难以分辨。' },
  { id: 'brain-10', text: '人类只使用了大脑的 10%。', answer: false, note: '脑成像显示几乎所有脑区都有活动，只是不会同时同等活跃。' },
  { id: 'goldfish', text: '金鱼的记忆只有 3 秒。', answer: false, note: '实验表明金鱼能把习得的信息记住数月。' },
  { id: 'lightning', text: '闪电从不会两次击中同一个地方。', answer: false, note: '高大建筑常被反复击中，帝国大厦每年会被击中二十次左右。' },
  { id: 'everest', text: '珠穆朗玛峰的峰顶是地球表面离地心最远的点。', answer: false, note: '由于地球赤道隆起，离地心最远的是厄瓜多尔的钦博拉索山峰顶。' },
  { id: 'sunlight', text: '阳光从太阳到达地球大约需要 8 分钟。', answer: true, note: '日地平均距离约 1.5 亿公里，光走完它大约需要 8 分 20 秒。' },
  { id: 'bats', text: '蝙蝠是瞎的。', answer: false, note: '蝙蝠都有视力，许多果蝠视力还很好；回声定位是额外的能力。' },
  { id: 'bacteria', text: '人体内细菌细胞的数量与人体自身细胞的数量大致相当。', answer: true, note: '2016 年的估算认为两者大约是 1.3 比 1，而不是常说的 10 比 1。' },
  { id: 'banana', text: '香蕉具有微弱的天然放射性。', answer: true, note: '香蕉富含钾，其中有一小部分是放射性的钾-40。' },
  { id: 'perihelion', text: '地球一年中离太阳最近的时候，正是北半球的冬季。', answer: true, note: '地球每年一月初经过近日点；季节由地轴倾斜决定，而不是距离。' },
  { id: 'vikings', text: '维京战士的头盔上有角。', answer: false, note: '考古发现的维京头盔没有角，带角的形象主要来自 19 世纪的艺术和歌剧服装。' },
  { id: 'napoleon', text: '拿破仑的身高明显低于当时法国男性的平均水平。', answer: false, note: '拿破仑约 1.69 米，与当时法国男性平均身高相当；“矮小”的印象部分来自单位换算和宣传。' },
];

export interface CalibrationEntry {
  q: string;
  conf: number;
  correct: boolean;
  /** The Beijing day (YYYY-MM-DD), no time of day; older entries have the month only (YYYY-MM).
   *  The server only ever gets the month (docs/BACKEND.md R9). */
  t: string;
}

export function calibrationHistory(): CalibrationEntry[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((e) => e && typeof e.conf === 'number') : [];
  } catch {
    return [];
  }
}

/** Appends an answer, keeping the last 200. */
export function recordCalibration(e: CalibrationEntry) {
  const list = [...calibrationHistory(), e].slice(-200);
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable: the answer still counts for this view */
  }
}

/** Today in Beijing time (the rules' timezone): the date an answer is kept with. */
export const answerDay = () => dayOf();
