export type Avatar = 'female' | 'male';
export type Expression = 'yaw' | 'nod' | 'gaze' | 'blink' | 'brows' | 'open' | 'round' | 'smile';

export interface ExaminerRig {
  readonly supports: Record<Expression, boolean>;
  readonly manual: Partial<Record<Expression, number>>;
  closeup(active: boolean): void;
  demo(): void;
  reset(): void;
  talk(active: boolean): void;
  boundary(character: string): void;
  dispose(): void;
}

export function loadRig(canvas: HTMLCanvasElement, avatar: Avatar, signal: AbortSignal): Promise<ExaminerRig>;
