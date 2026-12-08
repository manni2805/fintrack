import { describe, expect, it } from 'vitest';
import { SnakeNamingStrategy } from './snake-naming.strategy.js';

describe('SnakeNamingStrategy', () => {
  const strategy = new SnakeNamingStrategy();

  it('derives table names from class names in snake_case', () => {
    expect(strategy.tableName('SavingsGoal', undefined)).toBe('savings_goal');
  });

  it('keeps an explicit table name', () => {
    expect(strategy.tableName('User', 'app_users')).toBe('app_users');
  });

  it('derives column names in snake_case, including embedded prefixes', () => {
    expect(strategy.columnName('createdAt', '', [])).toBe('created_at');
    expect(strategy.columnName('amountCents', '', ['targetRate'])).toBe('target_rate_amount_cents');
  });

  it('keeps an explicit column name', () => {
    expect(strategy.columnName('amount', 'amount_cents', [])).toBe('amount_cents');
  });

  it('names join columns after the relation and the referenced column', () => {
    expect(strategy.joinColumnName('household', 'id')).toBe('household_id');
  });

  it('names join tables and their columns in snake_case', () => {
    expect(strategy.joinTableName('household', 'app_users', 'members')).toBe(
      'household_members_app_users',
    );
    expect(strategy.joinTableColumnName('household', 'id')).toBe('household_id');
    expect(strategy.joinTableColumnName('household', 'id', 'publicId')).toBe('household_public_id');
  });

  it('names relations in snake_case', () => {
    expect(strategy.relationName('ownerAccount')).toBe('owner_account');
  });
});
