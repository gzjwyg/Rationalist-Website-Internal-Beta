// Responses recorded from dev/mock-api.mjs (stream: false), replayed for deterministic ?shot= states.
// They are the mock backend's own canned answers, not invented content.

import type { AskResponse } from '../../lib/api.ts';

export const RECORDED: Record<string, { q: string; scope: "hpmor" | "library" | "all"; spoiler: number | null; res: AskResponse }> = {
  map: { q: "地图不是疆域是什么意思？", scope: "all", spoiler: 8, res: {"answer_id":"mock-mv46wf6m","covered":true,"answer":"\"地图不是疆域\"的意思是：你脑中对世界的信念（地图）和世界本身（疆域）是两回事 [1]。\n\n当事情和你的预期对不上、你感到困惑时，这种困惑本身就是信息——它说明地图和疆域在某处分开了 [2]。","citations":[{"n":1,"source_type":"article","title":"察觉你的困惑","url":"https://example.com/notice-your-confusion","local_url":"/library/noticing-confusion/#p-3","chapter":null,"author":null,"date":null,"quote_en":"Either way, the map is not the territory, and here the two have come apart.","quote_zh":"不管是哪种，地图不是疆域，而在这里两者分开了。","quote_zh_reviewed":true},{"n":2,"source_type":"article","title":"察觉你的困惑","url":"https://example.com/notice-your-confusion","local_url":"/library/noticing-confusion/#p-2","chapter":null,"author":null,"date":null,"quote_en":"Confusion is not a failure of intelligence. It is information.","quote_zh":"困惑不代表你不够聪明，它本身就是信息。","quote_zh_reviewed":true}],"model":{"name":"mock-model","provider":"mock","filing":null},"ai_generated":true,"spoiler_applied":{"work":"hpmor","max_chapter":8}} },
  refuse: { q: "HPMOR 的结局是什么？", scope: "hpmor", spoiler: 20, res: {"answer_id":"mock-mv46wf6x","covered":false,"answer":"这个问题涉及你还没读到的剧情（你设置的进度是第 20 章）。为了不剧透，我先不回答。读到后面，或者把进度改成\"已读完\"再问吧。","citations":[],"model":{"name":"mock-model","provider":"mock","filing":null},"ai_generated":true,"spoiler_applied":{"work":"hpmor","max_chapter":20}} },
};
