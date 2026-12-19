/** Shares of the full resolution, from sharp to fast. */
export const STEPS = [1, 0.85, 0.7, 0.6] as const;
const WINDOW = 45;
const SLOW_MS = 20;
const SMOOTH_MS = 17.5;
/** Drawing faster than this in JavaScript means that a slow frame is waiting for the GPU. */
const CPU_SHARE = 0.6;
const FIRST_RETRY_MS = 8_000;

/**
 * Lowers the drawing resolution while the GPU cannot keep up and carefully raises it again. If fewer pixels do not help,
 * the limit lies elsewhere (a battery saver holding 30 frames a second, for example) and full sharpness returns.
 */
export class Governor {
  private step = 0;
  private times: number[] = [];
  private work = 0;
  private smoothFor = 0;
  private retryAfter = FIRST_RETRY_MS;
  private rising = false;
  /** Frame time before the first reduction, until that reduction has proved useful. */
  private before = 0;
  private useless = false;

  get scale(): number {
    return STEPS[this.step]!;
  }

  /** Forget measurements, e.g. after loading or returning to the tab. */
  pause(): void {
    this.times = [];
    this.work = 0;
  }

  /** Takes the time since the last frame and the part spent in JavaScript. Returns true when `scale` changed. */
  frame(ms: number, workMs: number): boolean {
    if (this.useless) return false;
    if (ms > 250) {
      this.pause();
      return false;
    }
    this.times.push(ms);
    this.work += workMs;
    if (this.times.length < WINDOW) return false;
    // The median ignores single hitches, which resolution cannot prevent.
    const typical = this.times.sort((a, b) => a - b)[WINDOW >> 1]!;
    const total = this.times.reduce((sum, t) => sum + t, 0);
    const work = this.work / WINDOW;
    this.pause();

    if (typical > SLOW_MS) {
      this.smoothFor = 0;
      if (this.rising) this.retryAfter *= 4;
      this.rising = false;
      if (work > typical * CPU_SHARE) return false;
      if (this.step === 0) this.before = typical;
      if (this.step === STEPS.length - 1) {
        if (typical < this.before * 0.9) return false;
        this.useless = true;
        this.step = 0;
        return true;
      }
      this.step++;
      return true;
    }
    this.rising = false;
    this.smoothFor = typical < SMOOTH_MS ? this.smoothFor + total : 0;
    if (this.step === 0 || this.smoothFor < this.retryAfter) return false;
    this.smoothFor = 0;
    this.rising = true;
    this.step--;
    return true;
  }
}
