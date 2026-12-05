// A reading guide as a quest (docs/PROGRESSION.md#guides-as-quests): a progress bar over its items,
// a one-time moment when all are done, and, when the guide names a drill, a test before (前测) and
// after (后测) with the change between them.

import { escapeHtml as esc, load, save, toast } from './store.ts';
import { attempts } from '../lib/training.ts';

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function initQuest(root: HTMLElement, list: HTMLElement) {
  const boxes = [...list.querySelectorAll<HTMLInputElement>('[data-tick]')];
  const test = root.querySelector<HTMLElement>('[data-quest-test]');
  const slug = root.dataset.slug!;

  function update() {
    const done = boxes.filter((b) => b.checked).length;
    const all = done === boxes.length && boxes.length > 0;
    root.querySelector<HTMLElement>('[data-quest-count]')!.textContent = `${done}/${boxes.length}`;
    root.querySelector<HTMLElement>('[data-quest-bar]')!.style.width = `${(done / Math.max(1, boxes.length)) * 100}%`;
    root.classList.toggle('is-done', all);
    // When the guide was first completed: the 后测 must come after it.
    const doneAt = load<Record<string, string>>('guides:done-at', {});
    if (all && !doneAt[slug]) {
      doneAt[slug] = new Date().toISOString();
      save('guides:done-at', doneAt);
      toast(`✓ 任务线完成：《${root.dataset.title}》`);
    }
    if (!test) return;
    const runs = attempts().filter((a) => a.id === root.dataset.drill && !a.ungraded);
    const finished = doneAt[slug];
    const pre = (finished ? runs.find((r) => r.at < finished) : undefined) ?? runs[0];
    const post = finished ? [...runs].reverse().find((r) => r.at > finished && r !== pre) : undefined;
    const go = (label: string) => `<a class="btn primary" href="${esc(root.dataset.drillUrl!)}">${label}</a>`;
    if (!pre)
      test.innerHTML = all
        ? `<p><b>任务线读完了。</b>没有前测也没关系：现在测一次，记下你的水平。</p>${go('开始测试')}`
        : `<p><b>先做前测。</b>用几分钟记下你现在的水平；读完这条任务线再测一次，看看读书到底改变了什么。</p>${go('开始前测')}`;
    else if (!post)
      test.innerHTML = `<p>前测 <b>${pct(pre.score)}</b>。${all ? '任务线读完了，现在做后测，看看变化。' : '读完下面的内容后再做后测。'}</p>${all ? go('开始后测') : ''}`;
    else {
      const first = pre.score;
      const last = post.score;
      const d = Math.round((last - first) * 100);
      test.innerHTML = `<p class="quest-delta">前测 <b>${pct(first)}</b> → 后测 <b>${pct(last)}</b> <span class="${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${Math.abs(d)}</span></p>
        <p class="quest-note">${d > 0 ? '读过之后，实测确实提高了。' : '分数没有变高：也许值得回头重读，或者这项能力要靠练习而不是阅读。'}</p>`;
    }
  }
  update();
  return { update };
}
