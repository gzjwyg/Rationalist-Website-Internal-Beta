import { describe, expect, it } from 'vitest';
import { parsePostHead } from './post.ts';

describe('parsePostHead', () => {
  it('reads a character post: icon, name and screen name', () => {
    expect(parsePostHead('![凯尔瑟姆](img/a200467.jpg) **凯尔瑟姆** · 守序而混乱')).toEqual({
      name: '凯尔瑟姆',
      hint: '守序而混乱',
      avatar: { src: 'img/a200467.jpg', alt: '凯尔瑟姆' },
    });
    expect(parsePostHead('  ![](img/a1.jpg)**卡莉莎·塞瓦尔**  ')).toEqual({ name: '卡莉莎·塞瓦尔', avatar: { src: 'img/a1.jpg', alt: '' } });
  });

  it('marks narration posts, with or without an icon', () => {
    expect(parsePostHead('![林塔曼德](img/a8566.jpg) **林塔曼德** · 旁白')).toEqual({
      name: '林塔曼德',
      avatar: { src: 'img/a8566.jpg', alt: '林塔曼德' },
      narration: true,
    });
    expect(parsePostHead('**Iarwain** · 旁白')).toEqual({ name: 'Iarwain', narration: true });
    // The nameless placeholder (docs/CONTENT_FORMAT.md) is narration too, not a character without an icon.
    expect(parsePostHead('**旁白**')).toEqual({ name: '旁白', narration: true });
  });

  it('accepts a header without an icon only when it has a screen name', () => {
    expect(parsePostHead('**达斯伊兰** · 无名')).toEqual({ name: '达斯伊兰', hint: '无名' });
    expect(parsePostHead('**靠，什么鬼？**')).toBeNull();
    expect(parsePostHead('**凯尔瑟姆内部紧急会议，立刻召开！**')).toBeNull();
  });

  it('leaves figures, bold openings and ordinary paragraphs alone', () => {
    expect(parsePostHead('![一张图](img/fig.png)')).toBeNull();
    expect(parsePostHead('**啊，太好了，暖和。**“凯尔瑟姆，”她说。')).toBeNull();
    expect(parsePostHead('正文 ![图](img/a.png) **粗体**')).toBeNull();
    expect(parsePostHead('![凯尔瑟姆](img/a1.jpg) **凯尔瑟姆**\n正文')).toBeNull();
  });
});
