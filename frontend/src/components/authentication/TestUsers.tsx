'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import type { TestUser } from '@/types/user';

export default function TestUsers() {
  const { loginAsTestUser, isLoading } = useAuthStore();
  const [testUsers, setTestUsers] = useState<TestUser[] | null>(null);

  useEffect(() => {
    // the call fails when DEV_LOGIN is off, and then there is nothing to show
    api.getTestUsers().then(setTestUsers, () => setTestUsers(null));
  }, []);

  if (!testUsers) return null;

  return (
    <div className="space-y-2">
      <h2 className="text-sm text-center text-gray-400">Test users</h2>
      {testUsers.length === 0 && (
        <p className="text-sm text-center text-gray-400">
          No test users yet. Run <code>python manage.py seed_test_users</code> in <code>backend/</code>.
        </p>
      )}
      {testUsers.map(({ uid, label, description }) => (
        <button
          key={uid}
          type="button"
          // LoginForm shows the store's error message
          onClick={() => loginAsTestUser(uid).catch(() => {})}
          disabled={isLoading}
          className="w-full border border-gray-700 p-3 rounded-lg text-left bg-gray-800/30 hover:bg-gray-800/50 disabled:opacity-70 transition-all duration-200"
        >
          <span className="block text-gray-300">{label}</span>
          <span className="block text-sm text-gray-400">{description}</span>
        </button>
      ))}
    </div>
  );
}
