// Shapes shared by the build-time data step, the 3D scene and the 2D fallback.

export interface LabNode {
  id: string;
  zh: string;
  en: string;
  note: string;
  domain: string;
  kind: 'term' | 'name';
  /** Label importance rank, 1 = most linked / most used across the site, 0 = least. */
  imp: number;
}

export interface LabData {
  nodes: LabNode[];
  /** Flat xyz triples, one per node. */
  pos: number[];
  /** Flat [a, b, kind] triples; kind 0 = see_also / note mention, 1 = cluster neighbour. */
  links: number[];
}

/** Quality tiers. Medium is the ceiling: a higher tier cost far more than it showed. */
export type Tier = 'medium' | 'low';

/** What the page asks of whichever view (3D or 2D) is showing the constellation. */
export interface View {
  flyTo(id: string): void;
  /** Dim every node not in `ids`; null clears the filter. */
  filter(ids: Set<string> | null): void;
  clearSelection(): void;
  setTier?(tier: Tier): void;
  pause?(paused: boolean): void;
}

export const DOMAIN_LABEL: Record<string, string> = {
  rationality: '理性 RATIONALITY',
  bias: '偏误 BIAS',
  'ai-safety': 'AI 安全 AI SAFETY',
  ea: '有效利他 EA',
  community: '社群 COMMUNITY',
  hpmor: 'HPMOR',
};
