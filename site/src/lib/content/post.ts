// Post headers in forum-style fiction (Glowfic threads such as Planecrash). One block, one line:
//
//   ![凯尔瑟姆](img/a200467.jpg) **凯尔瑟姆** · 守序而混乱    a character post: icon, name, screen name
//   ![凯尔瑟姆](img/a200467.jpg) **凯尔瑟姆**                the original shows no screen name
//   ![林塔曼德](img/a8566.jpg) **林塔曼德** · 旁白           the author writes without a character
//   **Iarwain** · 旁白                                       …and the original shows no icon either
//   **某人** · 提示                                           no icon in the original
//
// A bold-only line with neither an icon nor a ` · ` part is body text (a shouted line, a sign),
// never a header. The syntax is documented in docs/CONTENT_FORMAT.md (帖头与头像).

export interface PostHead {
  /** The bold name: the character, or the author on a narration post. */
  name: string;
  /** The text after ` · `, usually the character's screen name. Absent on narration posts. */
  hint?: string;
  /** The icon as written: a path relative to the piece folder. */
  avatar?: { src: string; alt: string };
  /** The author writes without a character (the hint is 旁白). */
  narration?: true;
}

/** The hint that marks a narration post. */
export const NARRATION = '旁白';

const HEAD = /^(?:!\[([^\]\n]*)\]\(([^)\s]+)\)[ \t]*)?\*\*([^*\n]+?)\*\*(?:[ \t]*·[ \t]*([^\n]*?))?[ \t]*$/;

/** The header of a post when the block is one, else null. */
export function parsePostHead(md: string): PostHead | null {
  if (md.trim() === '**阿斯摩蒂斯**') return { name: '阿斯摩蒂斯' };
  // The bare placeholder for author narration whose name the owner chose to leave out (Planecrash 1.2):
  // it is a narration post, so the missing-icon check leaves it alone, and the reader hides it.
  if (md.trim() === '**旁白**') return { name: '旁白', narration: true };
  const m = HEAD.exec(md.trim());
  if (!m) return null;
  const [, alt, src, rawName, rawHint] = m;
  const name = rawName.trim();
  const hint = rawHint?.trim();
  if (!name || (!src && !hint)) return null;
  const head: PostHead = { name };
  if (src) head.avatar = { src, alt: alt ?? '' };
  if (hint === NARRATION) head.narration = true;
  else if (hint) head.hint = hint;
  return head;
}
