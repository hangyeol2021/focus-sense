export class StudyTimer {
  constructor(clock = () => performance.now()) { this.clock = clock; this.clear(); }
  clear() { this.accumulated = 0; this.since = null; }
  get running() { return this.since !== null; }
  start() { if (!this.running) this.since = this.clock(); }
  pause() { if (this.running) { this.accumulated += this.clock() - this.since; this.since = null; } }
  seconds() { return Math.floor((this.accumulated + (this.running ? this.clock() - this.since : 0)) / 1000); }
}
export function formatTime(total) {
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60].map(n => String(n).padStart(2, '0')).join(':');
}
