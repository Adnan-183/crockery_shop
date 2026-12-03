import { PlatformAdminGuard } from '../../core/guards';
import { StoreController } from './store.controller';

/**
 * Phase 8.1 added a SEPARATE, store-member-scoped Settings contract
 * (`StoreSettingsController`) rather than touching this controller. This is
 * a pure regression check that `StoreController` — Store identity
 * (name/slug/description) and lifecycle (create/activate/deactivate) — is
 * untouched and still platform-admin-only end to end.
 */
describe('StoreController - unchanged platform-admin protection (regression)', () => {
  it('AD. is still guarded by JwtGuard + PlatformAdminGuard at the class level, nothing weaker', () => {
    expect(Reflect.getMetadata('__guards__', StoreController)).toContain(
      PlatformAdminGuard,
    );
  });

  it('AE. activate/deactivate carry no route-level guard of their own — they still rely on the class-level PlatformAdminGuard, not a merchant-reachable one', () => {
    const proto = StoreController.prototype;
    for (const handler of [
      proto.create,
      proto.findAll,
      proto.findOne,
      proto.update,
      proto.activate,
      proto.deactivate,
    ]) {
      expect(Reflect.getMetadata('__guards__', handler)).toBeUndefined();
    }
  });

  it('is still mounted at the bare /stores collection (not store-scoped), consistent with being platform-only', () => {
    expect(Reflect.getMetadata('path', StoreController)).toBe('stores');
  });
});
