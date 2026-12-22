import { describe, expect, it } from 'vitest';
import {
  HOUSEHOLD_ACTIONS,
  type HouseholdAction,
  type HouseholdMembership,
  type PermissionDecision,
  canPerform,
  householdPermission,
  isAreaVisible,
} from './index.js';

const everythingShared = {
  shareGoals: true,
  shareRates: true,
  shareBalances: true,
  shareExemption: true,
};
const nothingShared = {
  shareGoals: false,
  shareRates: false,
  shareBalances: false,
  shareExemption: false,
};

const privateHousehold: HouseholdMembership = {
  isPrivate: true,
  role: 'admin',
  canEdit: true,
  ...everythingShared,
};
const admin: HouseholdMembership = {
  isPrivate: false,
  role: 'admin',
  canEdit: false,
  ...everythingShared,
};
const editor: HouseholdMembership = {
  isPrivate: false,
  role: 'member',
  canEdit: true,
  ...everythingShared,
};
const viewer: HouseholdMembership = {
  isPrivate: false,
  role: 'member',
  canEdit: false,
  ...everythingShared,
};

const decide = (
  membership: HouseholdMembership,
  action: HouseholdAction,
  ownsAccount = false,
): PermissionDecision => householdPermission(membership, action, { ownsAccount });

describe('household permission policy (ADR 0011)', () => {
  // The matrix of ADR 0011 for a shared household with every area shared.
  const matrix: [HouseholdAction, PermissionDecision, PermissionDecision, PermissionDecision][] = [
    // action                     admin     can_edit  view only
    ['household.read', 'allow', 'allow', 'allow'],
    ['household.rename', 'allow', 'forbid', 'forbid'],
    ['household.changeSharing', 'allow', 'forbid', 'forbid'],
    ['household.dissolve', 'allow', 'forbid', 'forbid'],
    ['household.leave', 'allow', 'allow', 'allow'],
    ['members.read', 'allow', 'allow', 'allow'],
    ['members.update', 'allow', 'forbid', 'forbid'],
    ['members.remove', 'allow', 'forbid', 'forbid'],
    ['invitations.manage', 'allow', 'forbid', 'forbid'],
    ['bankLogos.manage', 'allow', 'forbid', 'forbid'],
    ['goals.read', 'allow', 'allow', 'allow'],
    ['goals.write', 'allow', 'allow', 'forbid'],
    ['rates.read', 'allow', 'allow', 'allow'],
    ['rates.write', 'allow', 'allow', 'forbid'],
    ['accounts.read', 'allow', 'allow', 'allow'],
    ['accounts.create', 'allow', 'allow', 'forbid'],
    ['accounts.update', 'allow', 'forbid', 'forbid'],
    ['balances.set', 'allow', 'allow', 'forbid'],
    ['exemption.read', 'allow', 'allow', 'allow'],
    ['exemption.write', 'hide', 'hide', 'hide'],
    ['exemption.share', 'allow', 'allow', 'allow'],
  ];

  it('covers every action in the matrix test', () => {
    expect(matrix.map(([action]) => action).sort()).toEqual([...HOUSEHOLD_ACTIONS].sort());
  });

  it.each(matrix)('%s: admin %s, can_edit %s, view only %s', (action, a, e, v) => {
    expect(decide(admin, action)).toBe(a);
    expect(decide(editor, action)).toBe(e);
    expect(decide(viewer, action)).toBe(v);
  });

  describe('own accounts', () => {
    it('lets the owner change the account itself, whatever the permission', () => {
      expect(decide(editor, 'accounts.update', true)).toBe('allow');
      expect(decide(viewer, 'accounts.update', true)).toBe('allow');
    });

    it('lets the owner set the balance of an own account even when view only', () => {
      expect(decide(viewer, 'balances.set', true)).toBe('allow');
    });

    it('never lets ownership open an area that is not shared', () => {
      const hidden = { ...viewer, shareBalances: false };
      expect(decide(hidden, 'accounts.update', true)).toBe('hide');
      expect(decide(hidden, 'balances.set', true)).toBe('hide');
    });
  });

  describe('a sharing switch that is off', () => {
    const areas: [keyof typeof everythingShared, HouseholdAction[]][] = [
      ['shareGoals', ['goals.read', 'goals.write']],
      ['shareRates', ['rates.read', 'rates.write']],
      ['shareBalances', ['accounts.read', 'accounts.create', 'accounts.update', 'balances.set']],
    ];

    it.each(areas)('%s off hides the area from non-admins (404, not 403)', (flag, actions) => {
      for (const membership of [editor, viewer]) {
        for (const action of actions) {
          expect(decide({ ...membership, [flag]: false }, action, true)).toBe('hide');
        }
      }
    });

    it.each(areas)('%s off changes nothing for admins', (flag, actions) => {
      for (const action of actions)
        expect(decide({ ...admin, [flag]: false }, action)).toBe('allow');
    });

    it('shareExemption off hides shared exemption data from admins too', () => {
      for (const membership of [admin, editor, viewer]) {
        expect(decide({ ...membership, shareExemption: false }, 'exemption.read')).toBe('hide');
      }
    });

    it('shareExemption off still lets a member share: the data appears once it is on (B33)', () => {
      for (const membership of [admin, editor, viewer]) {
        expect(decide({ ...membership, shareExemption: false }, 'exemption.share')).toBe('allow');
      }
    });

    it('does not touch the household itself, its members or invitations', () => {
      const switchedOff = { ...admin, ...nothingShared };
      for (const action of [
        'household.read',
        'household.rename',
        'members.read',
        'invitations.manage',
      ] as const) {
        expect(decide(switchedOff, action)).toBe('allow');
      }
    });
  });

  describe('the private household', () => {
    it.each([
      'household.read',
      'household.rename',
      'members.read',
      'bankLogos.manage',
      'goals.write',
      'rates.write',
      'accounts.create',
      'accounts.update',
      'balances.set',
      'exemption.read',
      'exemption.write',
    ] as const)('allows %s', (action) => {
      expect(decide(privateHousehold, action)).toBe('allow');
    });

    it.each([
      'household.changeSharing',
      'household.dissolve',
      'household.leave',
      'members.update',
      'members.remove',
      'invitations.manage',
    ] as const)('forbids %s: it cannot be shared, dissolved or left', (action) => {
      expect(decide(privateHousehold, action)).toBe('forbid');
    });
  });

  it('hides sharing into a private household', () => {
    expect(decide(privateHousehold, 'exemption.share')).toBe('hide');
  });

  describe('helpers', () => {
    it('canPerform is true only for "allow"', () => {
      expect(canPerform(admin, 'household.rename')).toBe(true);
      expect(canPerform(viewer, 'household.rename')).toBe(false);
      expect(canPerform({ ...viewer, shareGoals: false }, 'goals.read')).toBe(false);
    });

    it('defaults to "not the account owner"', () => {
      expect(householdPermission(viewer, 'balances.set')).toBe('forbid');
    });

    it('isAreaVisible follows the switches, for admins only shareExemption counts', () => {
      expect(isAreaVisible({ ...viewer, shareGoals: false }, 'goals')).toBe(false);
      expect(isAreaVisible({ ...admin, shareGoals: false }, 'goals')).toBe(true);
      expect(isAreaVisible({ ...admin, shareExemption: false }, 'exemption')).toBe(false);
      expect(isAreaVisible(viewer, 'balances')).toBe(true);
    });
  });
});
