/** Frames averaged before the picture's sharpness is changed. */
const FRAMES = 8;
/** Slower than this, in milliseconds a frame, the drawing starts to hold up buttons and typing. */
const SLOW_FRAME_MS = 90;
/** A longer gap means the tab was hidden or busy elsewhere, so it says nothing about drawing speed. */
const PAUSE_MS = 2000;
const STEP = 0.7;
const LOWEST = 0.5;

/**
 * Lowers the drawing resolution on computers that cannot keep up, such as those without a graphics card.
 * It never raises it again, so the picture does not flicker between two sharpness levels.
 */
export function createFrameBudget() {
  let total = 0, count = 0, scale = 1;
  return {
    get scale() { return scale; },
    /** Takes the time since the last drawn frame. Returns true when the scale has just changed. */
    record(frameMs: number): boolean {
      if (frameMs > PAUSE_MS) { total = count = 0; return false; }
      total += frameMs;
      if (++count < FRAMES) return false;
      const slow = total / count > SLOW_FRAME_MS;
      total = count = 0;
      if (!slow || scale <= LOWEST) return false;
      scale = Math.max(LOWEST, scale * STEP);
      return true;
    }
  };
}
