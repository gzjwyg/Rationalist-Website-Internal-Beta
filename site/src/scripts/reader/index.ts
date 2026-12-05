// Reader feature order preserves the original listener registration order.
import { ReaderContext } from './context.ts';
import { $ } from './dom.ts';
import { init as footnotes } from './footnotes.ts';
import { init as hover } from './hover.ts';
import { init as images } from './images.ts';
import { init as keys } from './keys.ts';
import { init as menu } from './menu.ts';
import { init as noteLinks } from './note-links.ts';
import { init as podcast } from './podcast.ts';
import { init as progress } from './progress.ts';
import { init as selection } from './selection.ts';
import { init as share } from './share.ts';
import { init as sidetoc } from './side-toc.ts';
import { init as sidenotes } from './sidenotes.ts';
import { init as terms } from './terms.ts';
import { init as toc } from './toc.ts';

export function initReader() {
  const reader = $<HTMLElement>('[data-reader]');
  if (!reader) return;
  const ctx = new ReaderContext(reader);
  menu(ctx);
  terms(ctx);
  footnotes(ctx);
  hover(ctx);
  noteLinks(ctx);
  share(ctx);
  progress(ctx);
  toc(ctx);
  selection(ctx);
  sidenotes(ctx);
  sidetoc(ctx);
  podcast(ctx);
  images(ctx);
  keys(ctx);
}
