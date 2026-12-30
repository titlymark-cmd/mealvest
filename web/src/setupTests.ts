import "@testing-library/jest-dom";
import { TextDecoder, TextEncoder } from "util";

// jsdom (jest 27) lacks these; react-router v7 needs them at import time.
Object.assign(global, { TextEncoder, TextDecoder });

// jsdom does not implement IntersectionObserver. Keep it deterministic in
// component tests while preserving the browser API shape used by the UI.
class TestIntersectionObserver {
  private callback: IntersectionObserverCallback;
  constructor(callback: IntersectionObserverCallback) { this.callback = callback; }
  observe(target: Element) {
    this.callback([{ target, isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
  unobserve(_target: Element) {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] { return []; }
}
Object.assign(global, { IntersectionObserver: TestIntersectionObserver });
