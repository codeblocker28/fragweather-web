import { describe, expect, it, vi } from 'vitest';
import { createControllerReloadGuard, wireSwAutoUpdate } from './swUpdate';

describe('controllerchange reload guard', () => {
  it('reloads exactly once across repeated controllerchange events', () => {
    const reload = vi.fn();
    const handler = createControllerReloadGuard(reload);
    handler();
    handler();
    handler();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload before the first controllerchange', () => {
    const reload = vi.fn();
    createControllerReloadGuard(reload);
    expect(reload).not.toHaveBeenCalled();
  });

  it('wireSwAutoUpdate is a no-op without a serviceWorker (node/old browsers)', () => {
    expect(wireSwAutoUpdate()).toBe(false);
  });
});
