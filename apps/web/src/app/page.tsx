'use client';

import React from 'react';
import { CustomerDashboard } from '@/components/CustomerDashboard';
import { LoginPanel } from '@/components/LoginPanel';
import { useAuth } from '@/components/QueryProvider';

export default function HomePage() {
  const { user } = useAuth();
  return user ? <CustomerDashboard /> : <LoginPanel />;
}
