## 为什么有这一页

这份样张展示了导入文章可能包含的所有富文本元素。它是为 Rat-webs 演示编写的，不是任何已发表文章的译文。[^why]

## 公式

贝叶斯定理把假设 $H$ 和证据 $E$ 联系起来：

$$
P(H \mid E) = \frac{P(E \mid H)\,P(H)}{P(E)}
$$

写成赔率形式，更新只需要一次乘法：后验赔率等于先验赔率乘以似然比 $\frac{P(E \mid H)}{P(E \mid \neg H)}$。

## 图片

![两根柱子：先验 20%，后验 50%](img/update.svg "图 1　似然比为 4 的证据，把 20% 的先验变成 50%。")

![两条后验对先验的曲线](img/curve.png "图 2　似然比为 4（蓝）和 1/4（橙）时，后验随先验的变化。")

## 表格

| 先验 | 似然比 | 后验 |
|---|---|---|
| 20% | 4 | 50% |
| 50% | 4 | 80% |
| 80% | 4 | 94% |

## 链接

正文里的链接和术语用颜色区分。指向本站已有译文的链接是蓝色，会改为本站译文，比如[《察觉你的困惑》](https://example.com/notice-your-confusion)；外部链接是紫色并带 ↗，在新标签页打开原网站，比如 [LessWrong 首页](https://www.lesswrong.com/)；术语在每篇第一次出现时标为绿色点线，点开可以看到译名和说明。在电脑上，把鼠标停在链接上会先看到预览；还没有译文的 LessWrong 文章，比如[《让信念为预期付租金》](https://www.lesswrong.com/posts/a7n8GdKiAZRX86T5A/making-beliefs-pay-rent-in-anticipated-experiences)，预览里有原文链接。

## 双链与段落引用

写译文时可以用双链指向本站的页面，不必查网址：`[[library/noticing-confusion]]` 显示为[[library/noticing-confusion]]。也可以只写标题或目录名，还可以换一种说法，比如[[look-for-the-disconfirming-case|讲寻找反例的那一篇]]。双链可以指向某一段，比如[[noticing-confusion#p-2]]，在电脑上把鼠标停在上面，会先看到那一段。术语也能这样链接：[[贝叶斯定理]]。

被链接的页面末尾会列出“链接到本篇”的地方，并附上链接前后的文字。

原文整段引用了本站已有译文的段落时，可以直接嵌入那一段。那一段修订后，这里的引文也跟着更新：

![[noticing-confusion#p-2]]

## 隐藏和折叠内容

> [!summary] 要点
> 原文里的摘要框、提醒框这类方框，用 Obsidian 的提示框写法：`summary`、`note`、`tip`、`warning`、`quote`。

> [!warning]- 什么时候不用提示框
> 提示框只对应原文已有的方框。译者自己的补充写在 notes.yaml 里，不要写成提示框。

> [!spoiler] 练习答案
> 后验是 50%：先验赔率 1:4 乘以似然比 4，得到 1:1。

> [!details] 赔率形式的推导
> 用关于 $H$ 的贝叶斯定理除以关于 $\neg H$ 的同一定理，$P(E)$ 就约掉了。

> [!embed] https://example.com/post/123
> 原文里嵌入的帖子会变成一张引用卡片，附有原帖链接。

***

脚注统一放在页面末尾。[^units]

[^why]: docs/IMPORT.md 描述的导入工具，产出的就是这种格式的文件。

[^units]: 概率四舍五入到整数百分比。
