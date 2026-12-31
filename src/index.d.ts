export type Place = "top right" | "top left" | "bottom right" | "bottom left" | "top" | "bottom" | "left" | "right" | "center" | [x: number, y: number] | Element | (string & {});
export interface Effect {
  id: string;
  name: string;
  warm?(): unknown;
  hold?(): void;
  drop?(): void;
  turn?(): boolean;
  play(click: { toDark: boolean; origin: [number, number]; flip: () => void }): unknown;
}
export interface Options {
  effect?: Effect;
  /** where it bursts out, the button by default */
  from?: Place | null;
  /** 1 is normal, 0.5 takes twice as long, 2 is twice as fast */
  speed?: number;
  attribute?: "class" | "data-theme" | (string & {});
  /** change the theme yourself */
  flip?: (dark: boolean) => void;
}
export function themeSwitch(button: string | Element, options?: Options): {
  play(from?: Place): Promise<void>;
  use(effect: Effect): void;
  destroy(): void;
};
