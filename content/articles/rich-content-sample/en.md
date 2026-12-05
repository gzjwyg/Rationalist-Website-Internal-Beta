## Why this page exists

This sample shows every rich element an imported article can contain. It was written for the Rat-webs demo and is not a translation of a published article.[^why]

## Formulas

Bayes' theorem relates a hypothesis $H$ to evidence $E$:

$$
P(H \mid E) = \frac{P(E \mid H)\,P(H)}{P(E)}
$$

In odds form the update is one multiplication: the posterior odds are the prior odds times the likelihood ratio $\frac{P(E \mid H)}{P(E \mid \neg H)}$.

## Figures

![Two bars: a prior of 20% and a posterior of 50%](img/update.svg "Figure 1. Evidence with a likelihood ratio of 4 moves a 20% prior to 50%.")

![Two curves of posterior against prior](img/curve.png "Figure 2. Posterior against prior for likelihood ratios of 4 (blue) and 1/4 (orange).")

## Tables

| Prior | Likelihood ratio | Posterior |
|---|---|---|
| 20% | 4 | 50% |
| 50% | 4 | 80% |
| 80% | 4 | 94% |

## Links

Links and terms in the text have their own colours. A link to an article we have translated is blue and points to our translation, like [Notice Your Confusion](https://example.com/notice-your-confusion); an external link is purple with ↗ and opens the original site in a new tab, like [the LessWrong front page](https://www.lesswrong.com/); a glossary term is marked with a green dotted line the first time it appears, and shows its translation and notes when clicked. On a computer, resting the pointer on a link shows a preview first; for a LessWrong post we have not translated yet, like [Making Beliefs Pay Rent](https://www.lesswrong.com/posts/a7n8GdKiAZRX86T5A/making-beliefs-pay-rent-in-anticipated-experiences), the preview links to the original.

## Hidden and collapsible sections

> [!spoiler] Answer to the exercise
> The posterior is 50%: prior odds of 1:4 times a likelihood ratio of 4 give odds of 1:1.

> [!details] Deriving the odds form
> Divide Bayes' theorem for $H$ by the same theorem for $\neg H$. The $P(E)$ terms cancel.

> [!embed] https://example.com/post/123
> A post embedded in the original article becomes a quoted card with a link to the original.

***

Footnotes are collected at the end of the page.[^units]

[^why]: The importer described in docs/IMPORT.md produces files in exactly this format.

[^units]: Probabilities are rounded to whole percentages.
