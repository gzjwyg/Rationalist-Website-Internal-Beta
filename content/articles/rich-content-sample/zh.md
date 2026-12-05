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

指向本站已翻译文章的链接会改为本站译文，比如[《察觉你的困惑》](https://example.com/notice-your-confusion)。其他链接在新标签页打开原网站，比如 [LessWrong 首页](https://www.lesswrong.com/)。在电脑上，把鼠标停在链接上会先看到预览；还没有译文的 LessWrong 文章，比如[《让信念为预期付租金》](https://www.lesswrong.com/posts/a7n8GdKiAZRX86T5A/making-beliefs-pay-rent-in-anticipated-experiences)，预览里可以直接提议翻译。

## 隐藏和折叠内容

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
