// Firestore Security Rules Test Specification (Phase 0 TDD)
// Verifies the 12 adversarial payloads against firestore.rules when run with @firebase/rules-unit-testing.

export interface DirtyDozenCase {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  { id: 1, name: 'Cross-User Contact Read', path: '/users/uid_a/contacts/c1', operation: 'get', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Cross-User Call History List', path: '/users/uid_a/callHistory', operation: 'list', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Unverified Email Write', path: '/users/uid_a/contacts/c1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Identity Spoofing on Create', path: '/users/uid_a/contacts/c1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Shadow Field Injection', path: '/users/uid_a/contacts/c1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Oversized Doc ID Poisoning', path: '/users/uid_a/contacts/long_id', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Oversized Name Value Poisoning', path: '/users/uid_a/contacts/c1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Invalid Phone Number Pattern', path: '/users/uid_a/contacts/c1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Spoofed Server Timestamp', path: '/users/uid_a/callHistory/call1', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Terminal Call State Reopening', path: '/users/uid_a/callHistory/call1', operation: 'update', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Device Un-Revocation Bypass', path: '/users/uid_a/devices/dev1', operation: 'update', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Immutable Owner Reassignment', path: '/users/uid_a/contacts/c1', operation: 'update', expected: 'PERMISSION_DENIED' },
];
